import { app, BrowserWindow, dialog, ipcMain, shell, Menu } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'

const engine = app.isPackaged ? join(process.resourcesPath, 'engine') : app.getAppPath()
const platform = import(pathToFileURL(join(engine, 'platform.mjs')))
const project = import(pathToFileURL(join(engine, 'project.mjs')))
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
				(input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r'))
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
	const { host, sdkVersion } = await platform
	return {
		version: app.getVersion(),
		ide: process.env.HBUILDERV_PATH || host().ide,
		home:
			process.env.TAO_PACKX_HOME ||
			(app.isPackaged ? join(app.getPath('userData'), 'workspace') : engine),
		output: app.isPackaged ? join(app.getPath('downloads'), 'Tao PackX') : join(engine, 'output'),
		sdkVersion
	}
})

ipcMain.handle('pick', async (_, kind, current) => {
	const extensions = { icon: ['png', 'jpg', 'jpeg'], store: ['keystore', 'jks', 'p12', 'pfx'] }[
		kind
	]
	const file = extensions || (kind === 'ide' && mac)
	const { filePaths } = await dialog.showOpenDialog(win, {
		defaultPath: current && existsSync(current) ? current : undefined,
		properties: file ? ['openFile'] : ['openDirectory', 'createDirectory'],
		filters: extensions ? [{ name: kind === 'icon' ? '应用图标' : '签名文件', extensions }] : []
	})
	return filePaths[0]
})

ipcMain.handle('check', async (_, { home, ide }) => {
	const { toolchain, builder } = await platform
	const state = { tools: toolchain(join(home, '.local')).ready }
	try {
		builder(ide)
	} catch (error) {
		state.error = error.message
	}
	return state
})

ipcMain.handle('project', async (_, dir) => {
	if (!isAbsolute(dir) || !existsSync(join(dir, 'manifest.json'))) return null
	return (await project).projectInfo(dir)
})

ipcMain.handle('reveal', () => {
	if (resultFile) shell.showItemInFolder(resultFile)
})

ipcMain.handle('run', async (_, action, config) => {
	if (busy) throw new Error('已有任务正在运行')
	const { home, ide, project, packageName, icon, output, sign, online } = config
	if (!isAbsolute(home)) throw new Error('请选择工作目录')
	const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', TAO_PACKX_HOME: home }
	const args = []
	const setup = action === 'setup'
	if (!setup) {
		if (!isAbsolute(project) || !isAbsolute(output)) throw new Error('请选择项目目录和输出目录')
		env.HBUILDERV_PATH = ide
		env.TAO_PACKX_OUTPUT = output
		args.push(project, '--package', packageName)
		if (icon) args.push('--icon', resolve(project, icon))
		if (online) args.push('--online')
		if (sign) {
			args.push('--sign')
			env.TAO_PACKX_STORE = config.store
			env.TAO_PACKX_ALIAS = config.alias
			env.TAO_PACKX_STORE_PASSWORD = config.storePassword
			env.TAO_PACKX_KEY_PASSWORD = config.keyPassword
		}
	}
	resultFile = null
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
		child.on('message', (data) => {
			if (data.step) win.webContents.send('progress', { step: data.step })
			if (data.file) resultFile = data.file
		})
		const code = await new Promise((resolve, reject) => {
			child.once('error', reject)
			child.once('close', resolve)
		})
		return { ok: code === 0 && (setup || !!resultFile), file: resultFile }
	} finally {
		busy = false
	}
})
