import { app, BrowserWindow, dialog, ipcMain, shell, Menu, safeStorage } from 'electron'
import { createHash } from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cacheItems, cacheUsage } from './cache.mjs'

const engine = app.isPackaged ? join(process.resourcesPath, 'engine') : app.getAppPath()
const platform = import(pathToFileURL(join(engine, 'platform.mjs')))
const vapor = import(pathToFileURL(join(engine, 'vapor-sdk.mjs')))
const project = import(pathToFileURL(join(engine, 'project.mjs')))
const ios = import(pathToFileURL(join(engine, 'ios.mjs')))
const plugins = import(pathToFileURL(join(engine, 'uniapp-plugins.mjs')))
const mac = process.platform === 'darwin'
let win
let busy = false
let cancelTask
let resultFile
let buildDir

if (!app.requestSingleInstanceLock()) {
	app.quit()
} else {
	app.on('second-instance', () => {
		if (win.isMinimized()) win.restore()
		win.focus()
	})
	app.whenReady().then(() => {
		if (!mac) Menu.setApplicationMenu(null)
		win = new BrowserWindow({
			width: 1120,
			height: 770,
			minWidth: 900,
			minHeight: 640,
			title: 'Tao PackX',
			backgroundColor: '#f6f7f9',
			icon: join(import.meta.dirname, 'icon.png'),
			webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true }
		})
		win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
		win.webContents.on('will-navigate', (e) => e.preventDefault())
		win.webContents.on('before-input-event', (event, input) => {
			if (
				busy &&
				(input.key === 'F5' ||
					((input.control || input.meta) && input.key.toLowerCase() === 'r'))
			)
				event.preventDefault()
		})
		win.on('close', (e) => {
			if (busy) {
				e.preventDefault()
				dialog.showMessageBox(win, {
					message: '请先取消当前任务，或等待任务完成后再退出。'
				})
			}
		})
		app.on('window-all-closed', () => app.quit())
		win.loadFile(join(import.meta.dirname, 'index.html'))
	})
}

ipcMain.handle('defaults', async () => {
	const { builderPath } = await platform
	return {
		version: app.getVersion(),
		mac,
		ide: builderPath(),
		hx: builderPath('uni-app'),
		home: resolve(
			process.env.TAO_PACKX_HOME ||
				(app.isPackaged ? join(app.getPath('userData'), 'workspace') : engine)
		),
		output: app.isPackaged
			? join(app.getPath('downloads'), 'Tao PackX')
			: join(engine, 'output')
	}
})

ipcMain.handle('sdk-download', (_, target) =>
	shell.openExternal(
		'https://nativesupport.dcloud.net.cn/AppDocs/download/' +
			(target === 'ios' ? 'ios' : 'android') +
			'.html'
	)
)

ipcMain.handle('appkey-help', () =>
	shell.openExternal('https://nativesupport.dcloud.net.cn/AppDocs/usesdk/appkey.html')
)

ipcMain.handle('pick', async (_, kind, current) => {
	const extensions = {
		icon: ['png', 'jpg', 'jpeg'],
		store: ['keystore', 'jks', 'p12', 'pfx'],
		profile: ['mobileprovision']
	}[kind]
	const pickerName = {
		icon: '应用图标',
		profile: 'iOS 描述文件',
		store: 'Android 签名文件'
	}[kind]
	const file = extensions || (kind === 'ide' && mac)
	const { filePaths } = await dialog.showOpenDialog(win, {
		defaultPath: current && existsSync(current) ? current : undefined,
		properties: file ? ['openFile'] : ['openDirectory', 'createDirectory'],
		filters: extensions ? [{ name: pickerName, extensions }] : []
	})
	return filePaths[0]
})

ipcMain.handle(
	'check',
	async (_, { home, ide, platform: target, projectType = 'uni-app-x', sdks = {} }) => {
		const { toolchain, builder } = await platform
		const local = join(home, '.local')
		const state = { tools: target === 'ios' || toolchain(local, undefined, projectType).ready }
		try {
			const tool = builder(ide, undefined, projectType)
			state.builder = { kind: tool.kind, version: tool.version }
			if (projectType === 'uni-app') {
				const { uniAppSdk, sdkDirectory } = await project
				const defaultPath = sdkDirectory(home, target, tool.version)
				state.sdk =
					sdks[target + '@' + tool.version] ||
					(existsSync(defaultPath) ? defaultPath : sdks[target]) ||
					defaultPath
				uniAppSdk(state.sdk, target, tool.version)
				state.sdkReady = true
			} else {
				state.vaporReady = (await vapor).vaporSdk(local, target, tool.version).ready
			}
			if (target === 'ios') {
				const { checkXcode } = await ios
				state.iosTools = await checkXcode(projectType === 'uni-app')
			}
		} catch (error) {
			state.error = error.message
			state.sdkHint = error.sdkHint
		}
		return state
	}
)

ipcMain.handle('project', async (_, dir) => {
	if (!isAbsolute(dir) || !existsSync(join(dir, 'manifest.json'))) return null
	const { projectInfo, projectManifest } = await project
	const source = projectManifest(dir)
	return { ...projectInfo(dir, source), appid: source.appid }
})

ipcMain.handle('profile-bundle', async (_, path) => {
	const { readIosProfile, profileBundle } = await ios
	return profileBundle(await readIosProfile(path))
})

ipcMain.handle('android-certificate', async (_, home, signing, create) => {
	if (!isAbsolute(home)) throw new Error('请选择工作目录')
	return (await platform).androidCertificate(join(home, '.local'), signing, create)
})

ipcMain.handle('icon-url', (_, dir, icon) => pathToFileURL(resolve(dir, icon)).href)

ipcMain.handle('credentials', async (_, scope, values) => {
	const id = createHash('sha256').update(scope).digest('hex')
	const file = join(app.getPath('userData'), 'credentials-' + id)
	if (values === null) {
		rmSync(file, { force: true })
		return
	}
	if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
		throw new Error('Linux 系统没有可用的加密凭据库，请使用 GNOME Keyring 或 KDE Wallet。')
	if (!values && !existsSync(file)) return null
	if (!(await safeStorage.isAsyncEncryptionAvailable()))
		throw new Error('系统加密不可用，请手动填写，凭据不会以明文保存。')
	if (values) {
		const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(values))
		writeFileSync(file, encrypted, { mode: 0o600 })
		return
	}
	const { result } = await safeStorage.decryptStringAsync(readFileSync(file))
	return JSON.parse(result)
})

ipcMain.handle('plugins', async (_, { project, home, platform, id, action }) => {
	if (!isAbsolute(project) || !isAbsolute(home)) throw new Error('请选择项目和工作目录')
	const { previewUniAppPlugins, inspectUniAppPlugins, importUniAppPlugin } = await plugins
	const options = { workspace: home, platform }
	if (!action) return previewUniAppPlugins(project, options)
	if (busy) throw new Error('请等待当前任务结束')
	if (action === 'market')
		return shell.openExternal('https://ext.dcloud.net.cn/plugin?name=' + encodeURIComponent(id))
	if (action === 'import') {
		const { filePaths } = await dialog.showOpenDialog(win, {
			title: '选择 ' + id + ' 解压后的目录（含 package.json 和 ' + platform + '/）',
			properties: ['openDirectory']
		})
		if (filePaths.length) importUniAppPlugin(project, { ...options, id, folder: filePaths[0] })
	} else if (action === 'remove') {
		const { nativePlugins } = inspectUniAppPlugins(project, options)
		const plugin = nativePlugins.find((item) => item.id === id && item.imported)
		if (!plugin) throw new Error('当前项目未导入该插件')
		const { response } = await dialog.showMessageBox(win, {
			message: '移除 ' + id + ' 的 ' + platform + ' 离线包副本？',
			detail: '只将工作目录中的副本移到回收站，保留原文件和项目内插件。',
			buttons: ['取消', '移除'],
			defaultId: 0,
			cancelId: 0
		})
		if (response === 1) await shell.trashItem(plugin.root)
	}
})

ipcMain.handle('open-hx', async (_, { ide, project: dir }) => {
	if (busy) throw new Error('请等待当前任务结束')
	if (!isAbsolute(dir) || !existsSync(join(dir, 'manifest.json')))
		throw new Error('请选择项目目录')
	const { program } = (await platform).builder(ide, undefined, 'uni-app')
	const exec = promisify(execFile)
	const env = { ...process.env }
	for (const key of Object.keys(env)) if (key.startsWith('TAO_PACKX_')) delete env[key]
	await exec(program, ['open'], { windowsHide: true, env })
	await exec(program, ['project', 'open', '--path', dir], { windowsHide: true, env })
})

ipcMain.handle('cache', async (_, home, id) => {
	if (!isAbsolute(home)) throw new Error('请选择工作目录')
	if (!id) return cacheUsage(home)
	if (busy) throw new Error('请等待当前任务结束')
	const item = cacheItems(home).find((entry) => entry.id === id)
	if (!item) throw new Error('缓存已变更，请重新查看')
	const { response } = await dialog.showMessageBox(win, {
		type: 'warning',
		message: '将「' + item.label + '」移到回收站？',
		detail:
			id === 'downloads'
				? '下次安装或检查工具链时可能需要重新下载。已安装的工具和 SDK 会保留。'
				: '以下目录中的构建记录、归档和其他文件都将移走。请确认已保留所需的成品。\n' +
					item.paths.join('\n'),
		buttons: ['取消', '移到回收站'],
		defaultId: 0,
		cancelId: 0
	})
	if (response !== 1) return
	if (busy) throw new Error('请等待当前任务结束')
	busy = true
	try {
		for (const path of item.paths) await shell.trashItem(path)
		if (item.paths.includes(buildDir)) buildDir = null
		return { buildDir }
	} finally {
		busy = false
	}
})

ipcMain.handle('reveal', () => {
	if (resultFile) shell.showItemInFolder(resultFile)
})
ipcMain.handle('open-build', () => {
	if (buildDir) return shell.openPath(buildDir)
})

// 只停止本次打包进程和它启动的命令，不按进程名结束其他项目。
async function stopTask(child) {
	if (!mac) {
		await promisify(execFile)('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
			windowsHide: true
		})
		return
	}
	const group = -child.pid
	try {
		process.kill(group, 'SIGTERM')
		for (let i = 0; i < 20; i++) {
			await wait(100)
			process.kill(group, 0)
		}
		process.kill(group, 'SIGKILL')
	} catch (error) {
		if (error.code !== 'ESRCH') throw error
	}
}
ipcMain.handle('cancel-task', () => cancelTask?.())

ipcMain.handle('run', async (_, action, config) => {
	const { probeDirectory } = await platform
	if (busy) throw new Error('已有任务正在运行')
	const {
		home,
		ide,
		project,
		packageName,
		icon,
		output,
		sign,
		online,
		projectType = 'uni-app-x',
		sdk,
		appkey
	} = config
	if (!isAbsolute(home)) throw new Error('请选择工作目录')
	const env = {
		...process.env,
		HBUILDER_PATH: ide,
		ELECTRON_RUN_AS_NODE: '1',
		TAO_PACKX_CONFIRM_RISK: '1',
		TAO_PACKX_HOME: home
	}
	const args = []
	const setup = action === 'setup'
	const checking = action === 'check'
	if (checking) args.push('--check')
	const target = config.platform || 'android'
	if (!['android', 'ios'].includes(target)) throw new Error('不支持的打包平台')
	if (target === 'ios' && !mac) throw new Error('iOS 本地打包需要 macOS 和 Xcode')
	args.push('--platform', target)
	if (projectType === 'uni-app') {
		if (setup) args.push('--project-type', projectType)
		if (sdk) args.push('--sdk', sdk)
	}
	if (!setup) {
		if (!isAbsolute(project) || (!config.debugBase && !isAbsolute(output)))
			throw new Error('请选择项目目录和输出目录')
		if (projectType === 'uni-app' && appkey) env.TAO_PACKX_APPKEY = appkey
		if (config.debugBase) args.push('--debug-base')
		else env.TAO_PACKX_OUTPUT = output
		args.push(project)
		if (projectType === 'uni-app' && config.allowMissingPlugins)
			args.push('--allow-missing-plugins')
		if (icon) args.push('--icon', resolve(project, icon))
		if (target === 'ios') {
			if (config.bundle) args.push('--bundle', config.bundle)
			args.push('--profile', config.profile)
		} else {
			if (packageName) args.push('--package', packageName)
			if (online) args.push('--online')
			if (sign) {
				args.push('--sign')
				env.TAO_PACKX_STORE = config.store
				env.TAO_PACKX_ALIAS = config.alias
				env.TAO_PACKX_STORE_PASSWORD = config.storePassword
				env.TAO_PACKX_KEY_PASSWORD = config.keyPassword
			}
		}
	}
	resultFile = null
	buildDir = null
	const dir = join(home, '.local', setup && target === 'android' ? 'downloads' : '')
	try {
		probeDirectory(dir)
	} catch (error) {
		if (!['EPERM', 'EACCES', 'EROFS'].includes(error.code)) throw error
		return { ok: false, workspaceError: `${dir}（${error.code}）` }
	}
	busy = true
	try {
		const child = spawn(
			process.execPath,
			[join(engine, setup ? 'setup.mjs' : 'packx.mjs'), ...args],
			{
				env,
				cwd: engine,
				detached: mac,
				windowsHide: true,
				stdio: ['ignore', 'pipe', 'pipe', 'ipc']
			}
		)
		for (const stream of [child.stdout, child.stderr]) {
			stream.setEncoding('utf8')
			stream.on('data', (text) => win.webContents.send('progress', { text }))
		}
		let canceled = false
		let stopping
		cancelTask = async () => {
			if (resultFile || stopping || child.exitCode !== null || child.signalCode) return
			stopping = stopTask(child)
				.then(() => {
					canceled = true
				})
				.catch((error) => {
					stopping = null
					win.webContents.send('progress', {
						text: '无法停止任务：' + error.message + '\n'
					})
				})
			await stopping
			return canceled
		}
		let skipped = []
		child.on('message', async (data) => {
			if (data.confirmRisk) {
				const { response } = await dialog.showMessageBox(win, {
					type: 'warning',
					message: '缺少插件原生实现，是否跳过并继续打包？',
					detail:
						data.confirmRisk.join('\n\n') +
						'\n\n仅本次跳过以上插件。相关功能可能失效，应用也可能无法启动。风险包仅供测试。',
					buttons: ['取消打包', '风险打包并继续'],
					defaultId: 0,
					cancelId: 0
				})
				canceled = response !== 1
				if (child.connected) child.send({ allowMissingPlugins: !canceled })
			}
			if (data.step) win.webContents.send('progress', { step: data.step })
			if ('certificate' in data || 'download' in data) win.webContents.send('progress', data)
			if (data.buildDir) buildDir = data.buildDir
			if (data.file) {
				resultFile = data.file
				skipped = data.skipped
			}
		})
		const code = await new Promise((resolve, reject) => {
			child.once('error', reject)
			child.once('close', resolve)
		})
		await stopping
		return {
			ok: code === 0 && (setup || checking || !!resultFile),
			file: resultFile,
			buildDir,
			skipped,
			canceled
		}
	} finally {
		cancelTask = null
		busy = false
	}
})
