import { app, BrowserWindow, dialog, ipcMain, shell, Menu, safeStorage } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'

const engine = app.isPackaged ? join(process.resourcesPath, 'engine') : app.getAppPath()
const platform = import(pathToFileURL(join(engine, 'platform.mjs')))
const vapor = import(pathToFileURL(join(engine, 'vapor-sdk.mjs')))
const project = import(pathToFileURL(join(engine, 'project.mjs')))
const ios = import(pathToFileURL(join(engine, 'ios.mjs')))
const plugins = import(pathToFileURL(join(engine, 'uniapp-plugins.mjs')))
const mac = process.platform === 'darwin'
let win
let busy = false
let resultFile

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
				dialog.showMessageBox(win, { message: '请等待当前任务完成后再退出。' })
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
		home:
			process.env.TAO_PACKX_HOME ||
			(app.isPackaged ? join(app.getPath('userData'), 'workspace') : engine),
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
	const pickerName = { icon: '应用图标', profile: 'iOS 描述文件', store: 'Android 签名文件' }[
		kind
	]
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
				checkXcode(projectType === 'uni-app')
			}
		} catch (error) {
			state.error = error.message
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

ipcMain.handle('reveal', () => {
	if (resultFile) shell.showItemInFolder(resultFile)
})

ipcMain.handle('run', async (_, action, config) => {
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
			args.push('--bundle', config.bundle, '--profile', config.profile)
		} else {
			args.push('--package', packageName)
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
	const dir = join(home, '.local', setup && target === 'android' ? 'downloads' : '')
	try {
		mkdirSync(dir, { recursive: true })
		const probe = join(dir, '.write-test-' + randomUUID())
		writeFileSync(probe, '', { flag: 'wx' })
		rmSync(probe)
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
				windowsHide: true,
				stdio: ['ignore', 'pipe', 'pipe', 'ipc']
			}
		)
		for (const stream of [child.stdout, child.stderr]) {
			stream.setEncoding('utf8')
			stream.on('data', (text) => win.webContents.send('progress', { text }))
		}
		let canceled = false
		let risk = config.allowMissingPlugins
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
				risk = response === 1
				canceled = !risk
				child.send({ allowMissingPlugins: risk })
			}
			if (data.step) win.webContents.send('progress', { step: data.step })
			if (data.file) resultFile = data.file
		})
		const code = await new Promise((resolve, reject) => {
			child.once('error', reject)
			child.once('close', resolve)
		})
		return { ok: code === 0 && (setup || !!resultFile), file: resultFile, risk, canceled }
	} finally {
		busy = false
	}
})
