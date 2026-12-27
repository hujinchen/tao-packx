import test from 'node:test'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import {
	cpSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	mkdirSync,
	renameSync,
	symlinkSync,
	writeFileSync,
	rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { _electron } from 'playwright-core'
import { builder, host, toolchain } from '../platform.mjs'
import { diagnose, installHint } from '../desktop/diagnosis.mjs'
import { sdkVersion } from '../project.mjs'

test('Windows 与两种 Mac 架构使用对应的 JDK 和 CLI', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tao-packx-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	for (const [system, arch] of [
		['darwin', 'x64'],
		['darwin', 'arm64'],
		['win32', 'x64']
	]) {
		const platform = host(system, arch)
		const tools = toolchain(root, platform)
		const mac = system === 'darwin'
		const app = join(root, mac ? 'Contents/Resources/app' : 'resources/app')
		const exe = mac ? join(app, 'bin/cli') : join(root, 'HBuilderV-Alpha.exe')
		mkdirSync(join(app, 'bin'), { recursive: true })
		writeFileSync(exe, '')
		const product = join(app, 'product.json')
		writeFileSync(product, '{}')
		assert.throws(() => builder(root, platform), /需要 HBuilder V/)
		writeFileSync(
			product,
			JSON.stringify({ nameShort: 'HBuilderV-Alpha', hbuilderxVersion: sdkVersion })
		)
		assert.deepEqual(builder(root, platform), {
			kind: 'HBuilder V',
			version: sdkVersion,
			program: exe,
			args: mac ? [] : [join(app, 'out/cli.js'), 'cli']
		})
		assert.equal(
			tools.java,
			join(
				root,
				mac
					? 'jdk21-' + arch + '/jdk-21.0.13.1+2/Contents/Home/bin/java'
					: 'jdk21/bin/java.exe'
			)
		)
		assert.equal(tools.zipalign.endsWith('.exe'), !mac)
		assert.equal(tools.ready, false)
	}
})

function mockToolchain(root, platform) {
	const tools = toolchain(root, platform)
	for (const file of [
		...tools.jdkFiles,
		...tools.gradleFiles,
		tools.aapt,
		tools.aapt2,
		tools.zipalign,
		join(tools.tools, 'lib/apksigner.jar'),
		join(root, 'android-sdk/platforms/android-36/android.jar'),
		tools.adb
	]) {
		mkdirSync(dirname(file), { recursive: true })
		writeFileSync(file, '')
	}
	return tools
}

test('Java 启动文件存在但缺少 keytool、jvm.cfg 或 Gradle CLI 时，工具链未就绪', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tao-packx-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const platform = host('win32', 'x64')
	const tools = mockToolchain(root, platform)
	assert.equal(toolchain(root, platform).ready, true)
	const pending = join(root, 'android-sdk/platforms/android-36.packx-installing')
	writeFileSync(pending, '')
	assert.equal(toolchain(root, platform).ready, false)
	rmSync(pending)
	for (const file of [
		tools.keytool,
		join(tools.javaHome, 'lib/jvm.cfg'),
		join(tools.gradle, 'gradle-gradle-cli-9.2.1.jar')
	]) {
		rmSync(file)
		assert.equal(toolchain(root, platform).ready, false)
		writeFileSync(file, '')
	}
})

test('打包前检查不导出、不下载，清空日志不影响后续输出和诊断，取消后可重试', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'packx-task-'))
	const local = join(temp, '.local')
	mockToolchain(local, host())
	writeFileSync(join(temp, 'manifest.json'), '{"appid":"__UNI__CHECK","app-android":{}}')
	const cli = join(temp, host().mac ? 'Contents/MacOS/cli' : 'cli.exe')
	mkdirSync(dirname(cli), { recursive: true })
	writeFileSync(cli, '')
	mkdirSync(join(temp, 'plugins/about'), { recursive: true })
	writeFileSync(join(temp, 'plugins/about/package.json'), JSON.stringify({ version: sdkVersion }))
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDER_PATH: temp, TAO_PACKX_HOME: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	const page = await app.firstWindow()
	page.setDefaultTimeout(10000)
	await page.waitForSelector('#health.ready')
	await page.fill('#project', temp)
	await page.keyboard.press('Tab')
	await page.waitForSelector('#preflight:enabled')
	assert.match(await page.innerText('#projectType'), /uni-app x · 仅支持 Vapor/)
	await page.fill('#output', cli)
	await page.click('#preflight')
	await page.waitForSelector('#status.failed')
	assert.match(await page.innerText('#log'), /输出目录不可写/)
	const output = join(temp, 'out-risk-test')
	await page.fill('#output', output)
	await page.click('#preflight')
	await page.waitForSelector('#status.success')
	assert.match(await page.innerText('#log'), /首次构建时将创建测试签名/)
	assert.deepEqual(readdirSync(output), [])
	for (const path of ['unpackage', '.local/downloads', '.local/build'])
		assert.ok(!existsSync(join(temp, path)))

	// 只替换任务命令，仍通过实际子进程、IPC 和系统取消操作验证结果。
	await app.evaluate(() => {
		const child = process.getBuiltinModule('child_process')
		const spawn = child.spawn
		const jobs = [
			'setTimeout(()=>{},15000)',
			'process.send({download:{name:"sdk.zip",received:1048576,total:4194304}}); setTimeout(()=>{},15000)',
			`console.error("ENOSPC")
			process.on("message", (action) => {
				if (action === "continue") return console.log("正在清理")
				console.error("导出失败")
				process.exitCode = 1
				process.disconnect()
			})`,
			`const file = require('path').join(process.env.TAO_PACKX_OUTPUT,'demo.apk')
			require('fs').writeFileSync(file,Buffer.alloc(1048576))
			process.send({file, buildDir:"build",skipped:[],details:{name:'示例应用',identifier:'com.demo',version:'1.2',code:12,signing:'signed',abis:['arm64-v8a'],release:'提醒'}})`,
			`const file = require('path').join(process.env.TAO_PACKX_HOME,'android_debug_vapor.apk')
			require('fs').writeFileSync(file,'base')
			process.send({file,skipped:["demo"],details:{name:'示例应用',identifier:'com.demo',version:'1.2',code:12,signing:'test',debugBase:true}})`
		]
		child.spawn = (program, args, options) =>
			(globalThis.job = spawn(program, ['-e', jobs.shift()], options))
		process.getBuiltinModule('module').syncBuiltinESMExports()
	})
	const preflight = page.locator('#preflight')
	const start = page.locator('#start')
	const layout = async (button) => [
		await button.boundingBox(),
		await start.boundingBox(),
		await start.innerText()
	]
	const before = await layout(preflight)
	await preflight.click()
	const cancel = page.getByRole('button', { name: '取消检查' })
	await cancel.waitFor()
	const during = await layout(cancel)
	const disabled = await start.isDisabled()
	await cancel.click()
	await page.waitForSelector('#message:has-text("已取消检查")')
	await page.waitForSelector('#preflight:enabled')
	assert.deepEqual(during, before)
	assert.deepEqual(await layout(preflight), before)
	assert.ok(disabled)
	await page.click('#start')
	await page.waitForSelector('#downloadName:has-text("sdk.zip")')
	assert.equal(await page.innerText('#downloadSize'), '1.0 / 4.0 MB · 25%')
	assert.equal(await page.locator('#downloadProgress').evaluate((bar) => bar.position), 0.25)
	await app.evaluate(({ BrowserWindow }) => {
		BrowserWindow.getAllWindows()[0].webContents.send('progress', {
			download: { name: 'next.zip', received: 2097152, total: 0 }
		})
	})
	await page.waitForSelector('#downloadName:has-text("next.zip")')
	assert.equal(await page.innerText('#downloadSize'), '已下载 2.0 MB')
	assert.equal(await page.locator('#downloadProgress').evaluate((bar) => bar.position), -1)
	await page.click('#stop')
	await page.waitForSelector('#message:has-text("已取消打包")')
	assert.equal(await page.isVisible('#download'), false)
	assert.equal(await page.isVisible('#reveal'), false)
	await page.click('#start')
	await page.waitForSelector('#log:has-text("ENOSPC")')
	await page.click('#clearLog')
	assert.equal(await page.textContent('#log'), '')
	await app.evaluate(() => globalThis.job.send('continue'))
	await page.waitForSelector('#log:has-text("正在清理")')
	assert.equal(await page.innerText('#log'), '正在清理\n')
	await page.click('#clearLog')
	await app.evaluate(() => globalThis.job.send('finish'))
	await page.waitForSelector('#status.failed')
	const log = await page.innerText('#log')
	assert.doesNotMatch(log, /ENOSPC|正在清理/)
	assert.match(log, /导出失败/)
	assert.match(log, /磁盘空间不足/)
	await page.click('#start')
	await page.waitForSelector('#status.success:has-text("打包完成，校验通过")')
	assert.equal(await page.isVisible('#openBuild'), true)
	assert.match(await page.innerText('#artifactReport'), /发布前检查.*提醒.*\.report\.json/)
	assert.match(
		await page.textContent('#artifact'),
		/示例应用.*APK.*1.0 MB.*com.demo.*1.2 \(12\).*自有签名.*arm64-v8a/s
	)
	assert.equal(await page.isVisible('#diagnosis'), false)
	await app.evaluate(({ dialog }) => {
		const child = process.getBuiltinModule('child_process')
		globalThis.installs = []
		globalThis.devices = [
			'',
			'a unauthorized',
			'a offline',
			'a device model:A\nb device model:B',
			'a device model:A',
			'a device',
			'a device'
		]
		child.execFile = (program, args, options, callback) => {
			if (!program.endsWith(process.platform === 'win32' ? 'adb.exe' : '/adb'))
				throw new Error('未使用工作目录的 adb')
			if (args[0] === 'devices')
				return callback(null, {
					stdout: 'List of devices attached\n' + globalThis.devices.shift()
				})
			globalThis.installs.push(args)
			if (globalThis.installs.length === 2)
				return callback(
					Object.assign(new Error('adb'), {
						stderr: 'Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE]'
					})
				)
			callback(null, { stdout: 'Performing Streamed Install\nSuccess\n' })
		}
		dialog.showMessageBox = async () => ({ response: 2 })
		process.getBuiltinModule('module').syncBuiltinESMExports()
	})
	for (const hint of ['未发现设备', '未授权', '离线', '已安装到 B', '签名与手机', '已安装到 a']) {
		await page.click('#installApk')
		await page.waitForSelector('#diagnosis:visible:has-text("' + hint + '")')
	}
	const file = join(output, 'demo.apk')
	writeFileSync(file, 'changed')
	await page.click('#installApk')
	await page.waitForSelector('#diagnosis:has-text("移走或更改")')
	assert.deepEqual(
		await app.evaluate(() => globalThis.installs),
		['b', 'a', 'a'].map((id) => ['-s', id, 'install', '-r', file])
	)
	await page.check('#debugBase')
	for (const id of ['openBuild', 'installApk', 'artifact', 'diagnosis'])
		assert.equal(await page.isVisible('#' + id), false)
	await page.click('#start')
	await page.waitForSelector('#status.success:has-text("风险打包")')
	assert.match(await page.innerText('#artifact'), /调试基座.*测试签名.*风险包.*demo/s)
})

test('环境设置识别正式版，切换工具后按完整版本恢复普通 SDK', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'packx-version-'))
	const stable = '5.39.2026120809'
	const classic = join(temp, 'classic')
	mkdirSync(classic)
	writeFileSync(join(classic, 'manifest.json'), '{"appid":"__UNI__A","app-plus":{}}')
	for (const version of [stable, sdkVersion]) {
		const ide = join(temp, version)
		mkdirSync(join(ide, 'plugins/about'), { recursive: true })
		writeFileSync(join(ide, 'plugins/about/package.json'), JSON.stringify({ version }))
		const cli = join(ide, process.platform === 'darwin' ? 'Contents/MacOS/cli' : 'cli.exe')
		mkdirSync(dirname(cli), { recursive: true })
		writeFileSync(cli, '')
		for (const path of [
			'libs/lib.5plus.base-release.aar',
			'libs/uniapp-v8-release.aar',
			'assets/data/dcloud_properties.xml',
			'assets/data/dcloud_control.xml'
		]) {
			const file = join(temp, 'sdk-' + version, 'SDK', path)
			mkdirSync(dirname(file), { recursive: true })
			writeFileSync(file, '')
		}
	}
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDER_PATH: join(temp, stable), TAO_PACKX_HOME: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	const page = await app.firstWindow()
	page.setDefaultTimeout(6000)
	await page.waitForSelector('#health.missing')
	await page.click('#preferences')
	assert.match(await page.innerText('#builderVersion'), /HBuilderX 5\.39.*自动下载/)
	await page.click('#cancel')
	await page.fill('#project', classic)
	await page.keyboard.press('Tab')
	for (const version of [stable, sdkVersion]) {
		await page.waitForSelector('#start:has-text("选择离线 SDK")')
		assert.equal(
			await page.innerText('#sdkHint'),
			'请将解压后的内容放入所选目录，打开该目录应直接看到 SDK 文件夹。'
		)
		assert.match(await page.innerText('#log'), /SDK\/libs\/lib\.5plus\.base-release\.aar/)
		await page.fill('#sdk', join(temp, 'sdk-' + version))
		await page.keyboard.press('Tab')
		await page.waitForSelector('#sdkHint:has-text("已匹配 HBuilderX ' + version + '")')
		await page.click('#preferences')
		const next = version === stable ? sdkVersion : stable
		await page.fill('#ide', join(temp, next))
		await page.keyboard.press('Tab')
		await page.waitForSelector('#builderVersion:has-text("HBuilderX ' + next + '")')
		await page.click('#options .primary')
	}
	await page.waitForSelector('#sdkHint:has-text("已匹配 HBuilderX ' + stable + '")')
	assert.equal(await page.inputValue('#sdk'), join(temp, 'sdk-' + stable))
})

test('桌面设置、签名切换、无效路径纠正和失败恢复', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'tao-packx-ui-'))
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDER_PATH: join(temp, 'ide'), TAO_PACKX_HOME: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	const page = await app.firstWindow()
	page.setDefaultTimeout(6000)
	await page.waitForSelector('#health.missing')
	assert.equal(await page.title(), 'Tao PackX')
	assert.equal(await page.innerText('header b'), 'Tao PackX')
	assert.match(await page.innerText('#start'), /配置开发工具/)
	await page.click('#preferences')
	await page.fill('#home', join(temp, 'other'))
	await page.keyboard.press('Escape')
	await page.click('#preferences')
	assert.equal(await page.inputValue('#home'), temp)
	await page.click('#cancel')
	assert.equal(await page.isChecked('#release'), true)
	await page.fill('#output', join(temp, 'out'))
	await page.check('#debugBase')
	assert.equal(await page.isVisible('#output'), false)
	assert.equal(await page.isDisabled('#output'), true)
	assert.match(await page.innerText('#baseHint'), /unpackage\/debug/)
	assert.match(await page.innerText('li:nth-child(2)'), /调试基座/)
	await page.check('#release')
	assert.equal(await page.inputValue('#output'), join(temp, 'out'))
	assert.equal(await page.isEnabled('#output'), true)
	await page.click('#sign')
	await page.fill('#keyPassword', 'test-only')
	await page.click('#test')
	assert.equal(await page.inputValue('#keyPassword'), '')
	assert.equal(await page.isVisible('#keys'), false)
	await page.fill('#project', join(temp, 'missing'))
	await page.keyboard.press('Tab')
	await page.waitForSelector('#project:invalid')
	writeFileSync(
		join(temp, 'manifest.json'),
		'{// project\n"name":"示例","appid":"__UNI__ABC","versionName":"1.2.3"}'
	)
	await page.fill('#project', temp)
	await page.keyboard.press('Tab')
	await page.waitForFunction(
		() => document.getElementById('metadata').textContent === '示例 · 1.2.3'
	)
	assert.equal(await page.locator('#project:valid').count(), 1)
	assert.equal(await page.inputValue('#packageName'), 'dev.taopackx.app__uni__abc')
	await page.fill('#packageName', 'wrong')
	assert.equal(await page.locator('#packageName:invalid').count(), 1)
	await page.fill('#packageName', 'dev.example.app')
	assert.equal(await page.locator('#packageName:valid').count(), 1)
	await page.click('#preferences')
	await page.fill('#home', 'relative-path')
	await page.click('#install')
	await page.waitForSelector('#status.failed')
	assert.match(await page.innerText('#log'), /请选择工作目录/)
	const denied = join(temp, 'denied')
	const downloads = join(denied, '.local', 'downloads')
	await app.evaluate((_, path) => {
		const fs = process.getBuiltinModule('fs')
		const mkdir = fs.mkdirSync
		fs.mkdirSync = (dir, options) => {
			if (dir === path) throw Object.assign(new Error('mkdir denied'), { code: 'EPERM' })
			return mkdir(dir, options)
		}
		process.getBuiltinModule('module').syncBuiltinESMExports()
	}, downloads)
	await page.click('#preferences')
	await page.fill('#home', denied)
	await page.click('#install')
	await page.waitForSelector('#status.failed:has-text("工作目录不可写")')
	const log = await page.innerText('#log')
	assert.ok(log.includes(downloads + '（EPERM）'))
	assert.match(log, /在「环境设置」中更换工作目录/)
	assert.match(log, /为当前用户授予工作目录的修改权限/)
	assert.equal(log.includes('以管理员身份运行'), process.platform === 'win32')
	await page.click('#preferences')
	await page.fill('#home', temp)
	await page.click('#install')
	await page.waitForSelector('#status.failed:has-text("安装失败")')
	assert.deepEqual(readdirSync(join(temp, '.local', 'downloads')), [])
	await page.reload()
	await page.waitForSelector('#health.missing')
	assert.equal(await page.inputValue('#packageName'), 'dev.example.app')
	assert.equal((await page.evaluate(() => localStorage.preferences)).includes('test-only'), false)
	if (process.platform === 'darwin') {
		await page.selectOption('#platform', 'ios')
		await page.waitForFunction(() => !document.getElementById('iosFields').disabled)
		assert.equal(await page.isVisible('#androidSigning'), false)
		assert.equal(await page.isVisible('#androidPackage'), false)
		assert.equal(await page.isVisible('#iosFields'), true)
		assert.equal(await page.isEditable('#bundle'), false)
		await page.fill('#profile', join(temp, 'app.mobileprovision'))
		await page.waitForSelector('#bundleHint:has-text("描述文件")')
		assert.equal(await page.innerText('li:nth-child(2)'), '构建并签名 IPA')
		await page.click('#preferences')
		await page.click('#options .primary')
		await page.reload()
		await page.waitForSelector('#health.missing')
		assert.equal(await page.inputValue('#platform'), 'ios')
		await page.waitForSelector('#bundleHint:has-text("描述文件")')
		assert.equal(await page.inputValue('#bundle'), '')
		assert.equal(await page.isEditable('#bundle'), false)
		await page.selectOption('#platform', 'android')
		assert.equal(await page.isVisible('#androidPackage'), true)
		assert.equal(await page.inputValue('#packageName'), 'dev.example.app')
	}
})

test('普通项目可在配置 SDK 前管理插件，切换 Vapor 隐藏入口并清除 AppKey', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'tao-packx-plugins-ui-'))
	const folder = join(temp, 'offline')
	const project = join(temp, 'classic')
	const vapor = join(temp, 'vapor')
	mkdirSync(join(folder, 'android'), { recursive: true })
	mkdirSync(project)
	mkdirSync(vapor)
	writeFileSync(
		join(project, 'manifest.json'),
		JSON.stringify({
			'appid': 'demo',
			'app-plus': {
				nativePlugins: {
					select: {
						__plugin_info__: {
							name: '文件选择',
							isCloud: true,
							url: 'https://example.test/plugin'
						}
					}
				},
				modules: { Camera: {} }
			}
		})
	)
	writeFileSync(join(vapor, 'manifest.json'), '{"appid":"demo","uni-app-x":{"vapor":true}}')
	writeFileSync(join(folder, 'android/select.jar'), 'test')
	writeFileSync(
		join(folder, 'package.json'),
		JSON.stringify({
			id: 'select',
			_dp_nativeplugin: {
				android: { plugins: [{ type: 'module', name: 'select', class: 'test.Select' }] }
			}
		})
	)
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDER_PATH: join(temp, 'missing'), TAO_PACKX_HOME: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	const page = await app.firstWindow()
	page.setDefaultTimeout(6000)
	await page.waitForSelector('#health.missing')
	await page.fill('#project', project)
	await page.keyboard.press('Tab')
	await page.click('#start:has-text("处理插件问题")')
	await page.waitForSelector('#pluginDialog .blocked')
	assert.match(
		await page.innerText('#missingPlugins'),
		/文件选择[\s\S]*select · 云端插件 · 缺少离线包/
	)
	assert.equal(await page.isVisible('#localList'), false)
	await page.click('#localSummary')
	assert.match(await page.innerText('#localList'), /Camera/)
	await app.evaluate(({ shell }) => {
		shell.openExternal = async (url) => {
			globalThis.marketUrl = url
		}
	})
	await page.click('#missingPlugins .market')
	assert.equal(
		await app.evaluate(() => globalThis.marketUrl),
		'https://ext.dcloud.net.cn/plugin?name=select'
	)
	await page.check('#allowMissingPlugins')
	await page.waitForSelector('#pluginSummary:has-text("风险打包")')
	await page.click('#closePlugins')
	await page.waitForSelector('#start:has-text("配置开发工具")')
	assert.equal(await page.getAttribute('#start', 'type'), 'button')
	await page.click('#pluginCheck')
	await page.uncheck('#allowMissingPlugins')
	await page.click('#openHx')
	await page.waitForSelector('#pluginFeedback:has-text("环境设置")')
	assert.doesNotMatch(await page.innerText('#pluginFeedback'), /HBuilder V/)
	await page.click('#pluginFeedback button')
	assert.equal(await page.innerText('#ideLabel'), 'HBuilderX')
	await page.click('#cancel')
	await app.evaluate(({ dialog }, dir) => {
		dialog.showOpenDialog = async () => ({ filePaths: [dir], canceled: false })
		dialog.showMessageBox = async () => ({ response: 0 })
	}, folder)
	await page.click('#pluginCheck')
	await page.click('button:has-text("导入离线包")')
	await page.waitForSelector('#pluginList:has-text("已导入工作目录")')
	assert.equal(await page.isVisible('#pluginReady'), true)
	assert.equal(await page.isVisible('#allowMissingPlugins'), false)
	await page.click('button:has-text("移除副本")')
	await page.click('#closePlugins')
	await page.waitForSelector('#start:has-text("配置开发工具")')
	assert.equal(existsSync(join(project, 'nativeplugins')), false)
	await page.fill('#appkey', 'appkey-demo')
	await page.fill('#sdk', join(temp, 'android'))
	await page.keyboard.press('Tab')
	await page.waitForFunction(() => localStorage.preferences?.includes('android'))
	assert.equal(
		(await page.evaluate(() => localStorage.preferences)).includes('appkey-demo'),
		false
	)
	await page.reload()
	await page.waitForSelector('#pluginSummary:has-text("未发现阻断项")')
	const original = join(project, 'nativeplugins/select')
	cpSync(folder, original, { recursive: true })
	await page.click('#pluginCheck')
	await page.waitForSelector('#pluginList:has-text("已导入工作目录")')
	await app.evaluate(({ dialog, shell }) => {
		dialog.showMessageBox = async () => ({ response: 1 })
		shell.trashItem = async (path) => {
			globalThis.trashPath = path
		}
	})
	await page.click('button:has-text("移除副本")')
	await page.waitForFunction(() => !document.getElementById('start').disabled)
	const copy = await app.evaluate(() => globalThis.trashPath)
	assert.equal(dirname(copy), join(temp, '.local/plugins'))
	renameSync(copy, join(temp, 'trash'))
	await page.click('#refreshPlugins')
	await page.waitForSelector('#pluginList:has-text("使用项目内插件")')
	assert.equal(existsSync(join(original, 'android/select.jar')), true)
	assert.equal(existsSync(join(folder, 'android/select.jar')), true)
	const uts = join(project, 'uni_modules/scan-plus')
	mkdirSync(join(uts, 'utssdk/app-android'), { recursive: true })
	writeFileSync(join(uts, 'encrypt'), '')
	await page.click('#refreshPlugins')
	await page.waitForSelector('#encryptedPlugins:has-text("源码授权版")')
	assert.equal(await page.isVisible('#nativeIssues'), false)
	assert.equal(await page.isVisible('#pluginReady'), false)
	assert.equal(await page.locator('#utsList .bundle').count(), 0)
	await page.click('#utsList .market')
	assert.equal(
		await app.evaluate(() => globalThis.marketUrl),
		'https://ext.dcloud.net.cn/plugin?name=scan-plus'
	)
	await page.check('#allowMissingPlugins')
	rmSync(join(uts, 'encrypt'))
	await page.click('#refreshPlugins')
	await page.waitForSelector('#pluginReady')
	assert.match(await page.innerText('#localList'), /scan-plus/)
	assert.equal(await page.isChecked('#allowMissingPlugins'), false)
	await page.click('#closePlugins')
	await page.fill('#appkey', 'appkey-demo')
	await page.fill('#project', vapor)
	await page.keyboard.press('Tab')
	await page.waitForSelector('#projectType:has-text("Vapor")')
	assert.equal(await page.isVisible('#pluginCheck'), false)
	assert.equal(await page.inputValue('#appkey'), '')
	assert.equal(await page.textContent('#ideLabel'), 'HBuilder V / HBuilderX')
	writeFileSync(join(project, 'manifest.json'), '{"appid":"demo","uni-app-x":{"vapor":false}}')
	await page.fill('#project', project)
	await page.keyboard.press('Tab')
	await page.waitForSelector('#projectType:has-text("启用 uni-app-x.vapor")')
	assert.ok(await page.isDisabled('#start'))
	assert.ok(await page.isDisabled('#preflight'))
})

test('应用图标跟随项目和平台，手动选择可以恢复为最新的 manifest 配置', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'packx-icon-'))
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDER_PATH: join(temp, 'missing'), TAO_PACKX_HOME: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	const page = await app.firstWindow()
	page.setDefaultTimeout(6000)
	await page.waitForSelector('#health.missing')
	const file = join(temp, 'manifest.json')
	const icons = {
		android: { xxxhdpi: '安卓 #1.png', hdpi: '缺失.png' },
		ios: { appstore: 'ios.png' }
	}
	const source = { 'appid': '__UNI__demo', 'app-plus': { distribute: { icons } } }
	for (const name of ['安卓 #1.png', 'ios.png', 'new.png', 'custom.png'])
		cpSync('desktop/icon.png', join(temp, name))
	writeFileSync(file, JSON.stringify(source))
	await page.fill('#project', temp)
	await page.keyboard.press('Tab')
	await page.waitForSelector('#iconPreview')
	assert.equal(await page.getAttribute('#icon', 'title'), join(temp, '安卓 #1.png'))
	assert.equal(await page.innerText('#iconName'), '使用项目图标')
	assert.match(await page.innerText('#iconHint'), /缺失.png.*补齐/)
	assert.match(await page.innerText('#iconSource'), /manifest.json/)
	icons.android.xxxhdpi = 'new.png'
	writeFileSync(file, JSON.stringify(source))
	await page.reload()
	await page.waitForSelector('#iconPreview')
	assert.equal(await page.getAttribute('#icon', 'title'), join(temp, 'new.png'))
	const custom = join(temp, 'custom.png')
	await app.evaluate(({ dialog }, path) => {
		dialog.showOpenDialog = async () => ({ filePaths: [path] })
	}, custom)
	await page.click('#pickIcon')
	await page.waitForSelector('#resetIcon')
	assert.equal(await page.isVisible('#iconHint'), false)
	assert.equal(await page.innerText('#iconSource'), 'custom.png')
	await page.reload()
	await page.waitForSelector('#iconPreview')
	assert.equal(await page.getAttribute('#icon', 'title'), custom)
	// Windows 也覆盖平台切换时的表单逻辑，不启动 iOS 构建。
	await page.locator('#platform option[value="ios"]').evaluate((el) => (el.disabled = false))
	await page.selectOption('#platform', 'ios')
	assert.equal(await page.getAttribute('#icon', 'title'), join(temp, 'ios.png'))
	await page.selectOption('#platform', 'android')
	assert.equal(await page.getAttribute('#icon', 'title'), custom)
	await page.click('#resetIcon')
	assert.equal(await page.isVisible('#iconHint'), true)
	assert.equal(await page.getAttribute('#icon', 'title'), join(temp, 'new.png'))
	rmSync(join(temp, 'new.png'))
	await page.reload()
	await page.waitForSelector('#iconHint:has-text("将使用默认图标")')
	assert.equal(await page.innerText('#iconName'), '使用默认图标')
	assert.equal(await page.innerText('#pickIcon'), '选择')
	await page.fill('#project', join(temp, 'missing'))
	await page.keyboard.press('Tab')
	await page.waitForSelector('#project:invalid')
	assert.equal(await page.getAttribute('#icon', 'title'), '')
	assert.equal(await page.isVisible('#iconPreview'), false)
})

test('包名按 AppID 生成，固定描述文件锁定 Bundle ID，通配符允许覆盖与恢复', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'tao-packx-ids-'))
	const change = (name) =>
		writeFileSync(
			join(temp, 'manifest.json'),
			JSON.stringify({
				'appid': '__UNI__IDS',
				name,
				'app-android': { distribute: { packageName: 'com.demo.' + name } },
				'app-ios': { distribute: { bundleId: 'org.demo.' + name } }
			})
		)
	change('first')
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDER_PATH: join(temp, 'missing'), TAO_PACKX_HOME: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	await app.evaluate(({ ipcMain }) => {
		ipcMain.removeHandler('pick')
		ipcMain.handle('pick', () => 'unix.UNIA944F1E.mobileprovision')
		ipcMain.removeHandler('profile-bundle')
		ipcMain.handle('profile-bundle', (_, path) => path.replace('.mobileprovision', ''))
		ipcMain.removeHandler('run')
		ipcMain.handle('run', (_, action, { bundle }) => {
			if (action === 'build')
				return {
					ok: true,
					file: '/demo.ipa',
					skipped: [],
					details: {
						identifier: bundle,
						name: 'iOS 示例',
						version: '1.0',
						code: '13',
						signing: 'release-testing',
						bytes: 1048576
					}
				}
			globalThis.preflight = { action, bundle }
			return { ok: true }
		})
	})
	const page = await app.firstWindow()
	page.setDefaultTimeout(6000)
	async function selectIos() {
		await page.locator('#platform option[value="ios"]').evaluate((el) => (el.disabled = false))
		await page.selectOption('#platform', 'ios')
	}
	await page.waitForSelector('#health.missing')
	await page.fill('#project', temp)
	await page.keyboard.press('Tab')
	await page.waitForSelector('#metadata:has-text("first")')
	change('second')
	await page.reload()
	await page.waitForSelector('#metadata:has-text("second")')
	assert.equal(await page.inputValue('#packageName'), 'dev.taopackx.app__uni__ids')
	assert.equal(await page.innerText('#packageSource'), '自动生成')
	assert.equal(await page.inputValue('#bundle'), 'org.demo.second')
	await page.fill('#packageName', 'com.custom.demo')
	await page.keyboard.press('Tab')
	await page.evaluate(() => {
		const prefs = JSON.parse(localStorage.preferences)
		Object.values(prefs.projects)[0].bundle = 'old.bundle'
		localStorage.preferences = JSON.stringify(prefs)
	})
	change('third')
	await page.reload()
	await page.waitForSelector('#metadata:has-text("third")')
	assert.equal(await page.inputValue('#packageName'), 'com.custom.demo')
	assert.equal(await page.innerText('#packageSource'), '自定义')
	assert.equal(await page.inputValue('#bundle'), 'org.demo.third')
	assert.equal(await page.innerText('#resetPackage'), '恢复默认包名')
	await page.click('#resetPackage')
	assert.equal(await page.inputValue('#packageName'), 'dev.taopackx.app__uni__ids')
	assert.equal(await page.isVisible('#resetPackage'), false)
	await selectIos()
	assert.equal(await page.isEditable('#bundle'), false)
	await page.click('#profile + button')
	await page.waitForSelector('#bundleSource:has-text("来自描述文件")')
	assert.equal(await page.inputValue('#bundle'), 'unix.UNIA944F1E')
	assert.equal(await page.isEditable('#bundle'), false)
	assert.equal(await page.isVisible('#resetBundle'), false)
	assert.match(await page.innerText('#bundleHint'), /org\.demo\.third.*unix\.UNIA944F1E/)
	await page.click('#preflight')
	await page.waitForSelector('#status.success')
	assert.deepEqual(await app.evaluate(() => globalThis.preflight), {
		action: 'check',
		bundle: 'unix.UNIA944F1E'
	})
	await page.reload()
	await page.waitForSelector('#metadata:has-text("third")')
	await selectIos()
	await page.waitForSelector('#bundleSource:has-text("来自描述文件")')
	assert.equal(await page.inputValue('#bundle'), 'unix.UNIA944F1E')
	await page.fill('#profile', '')
	assert.equal(await page.inputValue('#bundle'), 'org.demo.third')
	assert.equal(await page.isEditable('#bundle'), false)
	await page.fill('#profile', '*.mobileprovision')
	await page.waitForSelector('#bundle:not([readonly])')
	assert.equal(await page.inputValue('#bundle'), 'old.bundle')
	await page.click('#resetBundle')
	assert.equal(await page.inputValue('#bundle'), 'org.demo.third')
	assert.equal(await page.isVisible('#resetBundle'), false)
	await page.fill('#profile', 'com.demo.*.mobileprovision')
	await page.waitForSelector('#bundleHint:has-text("com.demo.*")')
	assert.equal(await page.inputValue('#bundle'), '')
	assert.equal(await page.isVisible('#resetBundle'), false)
	await page.fill('#bundle', 'com.demo.custom')
	await page.selectOption('#platform', 'android')
	await selectIos()
	await page.waitForSelector('#bundle:not([readonly])')
	assert.equal(await page.inputValue('#bundle'), 'com.demo.custom')
	await app.evaluate(({ ipcMain }) => {
		ipcMain.removeHandler('check')
		ipcMain.handle('check', () => ({
			tools: true,
			builder: { kind: 'HBuilderX', version: '5.39' }
		}))
	})
	await page.click('#preferences')
	await page.click('#options .primary')
	await page.click('#start')
	await page.waitForSelector('#artifact:has-text("Ad Hoc")')
	assert.match(await page.innerText('#artifact'), /IPA.*Bundle ID.*com.demo.custom.*1.0.*13/s)
	assert.equal(await page.isVisible('#installApk'), false)
	await page.check('#debugBase')
	assert.equal(await page.innerText('#message'), '等待开始')
	assert.equal(await page.innerText('#timer'), '00:00')
	assert.equal(await page.locator('li.done').count(), 0)

	writeFileSync(
		join(temp, 'manifest.json'),
		'{"appid":"__UNI__IDS","name":"empty","app-ios":{"distribute":{}},"app-harmony":{"distribute":{"bundleName":"unix.UNIA944F1E"}}}'
	)
	await page.reload()
	await page.waitForSelector('#metadata:has-text("empty")')
	await selectIos()
	await page.waitForSelector('#bundle:not([readonly])')
	assert.equal(await page.inputValue('#bundle'), 'com.demo.custom')
	await page.fill('#profile', 'unix.UNIA944F1E.mobileprovision')
	await page.waitForSelector('#bundleSource:has-text("来自描述文件")')
	assert.equal(await page.inputValue('#bundle'), 'unix.UNIA944F1E')
	assert.equal(await page.isVisible('#bundleHint'), false)
	await page.fill('#profile', '')
	assert.equal(await page.inputValue('#bundle'), '')
	await page.fill('#profile', '*.mobileprovision')
	await page.waitForSelector('#bundle:not([readonly])')
	for (const value of ['com.demo.custom', 'unix.UNIA944F1E']) {
		await page.fill('#bundle', value)
		assert.equal(await page.isVisible('#resetBundle'), false)
	}
	await page.reload()
	await page.waitForSelector('#metadata:has-text("empty")')
	await selectIos()
	await page.waitForSelector('#bundle:not([readonly])')
	assert.equal(await page.inputValue('#bundle'), 'unix.UNIA944F1E')
	assert.equal(await page.locator('#resetBundle').evaluate((el) => el.hidden), true)
	await page.selectOption('#platform', 'android')
	const defaultPackage = await page.inputValue('#packageName')
	await page.fill('#packageName', 'com.example.custom')
	assert.equal(await page.innerText('#resetPackage'), '恢复默认包名')
	await page.click('#resetPackage')
	assert.equal(await page.inputValue('#packageName'), defaultPackage)
	assert.equal(await page.innerText('#packageSource'), '自动生成')
})

test('命令行可在没有 AppKey 时提前创建测试签名，再次执行复用原证书', (t) => {
	const installed = toolchain(join(process.cwd(), '.local'))
	const jdk = existsSync(installed.keytool) ? installed.javaHome : process.env.JAVA_HOME
	if (!jdk) return t.skip('需要本地 JDK')
	const project = mkdtempSync(join(tmpdir(), 'packx-test-key-'))
	t.after(() => rmSync(project, { recursive: true, force: true }))
	writeFileSync(join(project, 'manifest.json'), '{"appid":"demo","app-plus":{}}')
	const local = join(project, '.local')
	const { javaHome } = toolchain(local)
	mkdirSync(dirname(javaHome), { recursive: true })
	symlinkSync(jdk, javaHome, 'junction')
	const store = join(local, 'android-user/debug.keystore')
	let original
	for (let i = 0; i < 2; i++) {
		const result = spawnSync(process.execPath, ['packx.mjs', project, '--test-certificate'], {
			env: {
				...process.env,
				TAO_PACKX_HOME: project,
				TAO_PACKX_APPKEY: '',
				HBUILDER_PATH: 'missing'
			},
			encoding: 'utf8'
		})
		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /AppID demo.*dev.taopackx.appdemo.*SHA1.*SHA256.*有效期/s)
		if (!i) original = readFileSync(store)
		else assert.deepEqual(readFileSync(store), original)
	}
	assert.ok(!existsSync(join(project, 'unpackage')))
})

test('新建自有签名会自动读取指纹，保留原文件和密码隐私', async (t) => {
	const tools = toolchain(join(process.cwd(), '.local'))
	const jdk = existsSync(tools.keytool) ? tools.javaHome : process.env.JAVA_HOME
	if (!jdk) return t.skip('需要本地 JDK')
	const temp = mkdtempSync(join(tmpdir(), 'packx-new-key-'))
	const store = join(temp, 'My Release.p12')
	const { javaHome } = toolchain(join(temp, '.local'))
	mkdirSync(dirname(javaHome), { recursive: true })
	symlinkSync(jdk, javaHome, 'junction')
	writeFileSync(join(temp, 'manifest.json'), '{"appid":"demo","app-android":{}}')
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, TAO_PACKX_HOME: temp, HBUILDER_PATH: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	await app.evaluate(({ dialog }, filePath) => {
		dialog.showSaveDialog = async () => ({ filePath })
	}, store)
	const page = await app.firstWindow()
	page.setDefaultTimeout(12000)
	await page.waitForSelector('#health.missing')
	await page.fill('#project', temp)
	await page.keyboard.press('Tab')
	await page.check('#sign')
	const password = 'local#test!123'
	await page.click('#generateStore')
	await page.fill('#newAlias', 'my_release')
	await page.fill('#newPassword', password)
	await page.fill('#repeatPassword', 'different')
	await page.click('#saveStore')
	await page.waitForSelector('#storeError:has-text("不一致")')
	assert.ok(!existsSync(store))
	await page.fill('#repeatPassword', password)
	await page.click('#saveStore')
	await page.waitForSelector('#certificateDetails[open]:has-text("SHA256")')
	assert.equal(await page.inputValue('#store'), store)
	assert.equal(await page.inputValue('#alias'), 'my_release')
	for (const field of ['keyPassword', 'storePassword'])
		assert.equal(await page.inputValue('#' + field), password)
	assert.equal(await page.isChecked('#rememberPasswords'), false)
	assert.equal(await page.inputValue('#newPassword'), '')
	assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes(password))
	assert.ok(!(await page.innerText('#log')).includes(password))
	const original = readFileSync(store)
	await page.click('#generateStore')
	await page.fill('#newPassword', password)
	await page.fill('#repeatPassword', password)
	await page.click('#saveStore')
	await page.waitForSelector('#storeError:has-text("已存在")')
	assert.deepEqual(readFileSync(store), original)
	await page.click('#cancelStore')
	assert.equal(await page.inputValue('#alias'), 'my_release')
})

test('按具体构建错误给出本地建议，未知错误保留原文', () => {
	for (const [input, expected] of [
		[
			'Could not resolve dependencies: No cached version available for offline mode',
			'离线依赖'
		],
		['Duplicate class foo found in modules A and B', '同一个类'],
		[
			'Manifest merger failed : uses-sdk:minSdkVersion 21 cannot be smaller than version 23',
			'最低 Android 版本'
		],
		['Manifest merger failed', '清单合并'],
		['Could not resolve org.foo:lib:1.0', '仓库'],
		['Keystore was tampered with', '证书库密码'],
		['Failed to read key', '密钥密码'],
		['SDK location not found', '工具链'],
		['No profiles for com.demo', 'Bundle ID'],
		['Provisioning profile "demo" has expired', '有效期'],
		['No signing certificate "Apple Development" found', '钥匙串']
	])
		assert.ok(diagnose(input)?.includes(expected), input)
	assert.equal(diagnose('BUILD FAILED'), undefined)
	assert.match(installHint('INSTALL_FAILED_VERSION_DOWNGRADE'), /versionCode/)
	assert.equal(installHint('other failure'), 'other failure')
})

test('安卓签名区预览证书指纹和有效期，更换签名时更新', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'packx-cert-'))
	writeFileSync(join(temp, 'manifest.json'), '{"name":"demo","appid":"one","app-plus":{}}')
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDER_PATH: join(temp, 'missing'), TAO_PACKX_HOME: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	await app.evaluate(({ ipcMain }) => {
		ipcMain.removeHandler('android-certificate')
		const cert = { sha1: 'AB:CD', sha256: '12:34', validTo: '2032-05-01' }
		let created = false
		ipcMain.handle('android-certificate', (_, home, signing, create) => {
			if (create) created = true
			if (!signing) return created ? cert : null
			if (signing.storePassword !== 'local-test') throw new Error('请核对证书库密码')
			return { ...cert, sha256: '56:78' }
		})
	})
	const page = await app.firstWindow()
	page.setDefaultTimeout(6000)
	await page.waitForSelector('#health.missing')
	await page.fill('#project', temp)
	await page.keyboard.press('Tab')
	await page.click('#generateTest')
	await page.waitForSelector('#certificateDetails[open]:has-text("12:34")')
	assert.equal(await page.isVisible('#generateTest'), false)
	assert.equal(await page.inputValue('#appkey'), '')
	await page.check('#sign')
	assert.equal(await page.isVisible('#certificateDetails'), false)
	await page.fill('#store', 'demo.jks')
	await page.fill('#alias', 'release')
	await page.fill('#storePassword', 'wrong')
	await page.keyboard.press('Tab')
	await page.waitForSelector('#certificateHint:has-text("请核对证书库密码")')
	await page.fill('#storePassword', 'local-test')
	await page.keyboard.press('Tab')
	await page.waitForSelector('#certificateDetails:has-text("56:78")')
	assert.match(await page.textContent('#certificateDetails'), /2032.*AB:CD.*56:78/s)
	assert.doesNotMatch(await page.evaluate(() => localStorage.preferences), /local-test|56:78/)
	await page.check('#test')
	await page.waitForSelector('#certificateDetails:has-text("12:34")')
})

test('按项目恢复打包选项，凭据可选加密保存并可忘记', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'tao-packx-remember-'))
	const first = join(temp, 'first')
	const second = join(temp, 'second')
	for (const dir of [first, second]) {
		mkdirSync(dir)
		writeFileSync(join(dir, 'manifest.json'), '{"appid":"__UNI__DEMO","app-plus":{}}')
	}
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDER_PATH: join(temp, 'missing'), TAO_PACKX_HOME: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	const page = await app.firstWindow()
	page.setDefaultTimeout(6000)
	await page.waitForSelector('#health.missing')
	async function choose(path) {
		await page.fill('#project', path)
		await page.keyboard.press('Tab')
		await page.waitForFunction(
			(dir) => JSON.parse(localStorage.preferences || '{}').project === dir,
			path
		)
	}
	await choose(first)
	assert.match(await page.innerText('#appkeyHint'), /__UNI__DEMO.*包名.*SHA1/)
	assert.match(await page.innerText('#signHint'), /测试签名/)
	await page.fill('#appkey', 'secret-appkey')
	await page.check('#rememberAppkey')
	const options = page.locator('.build-options')
	await options.evaluate((el) => el.scrollIntoView({ block: 'center' }))
	const position = () => options.evaluate((el) => el.getBoundingClientRect().top)
	const top = await position()
	for (const id of ['debugBase', 'release', 'sign', 'test', 'sign']) {
		await page.check('#' + id)
		assert.equal(await position(), top)
	}
	await page.fill('#store', 'demo.jks')
	await page.fill('#alias', 'release')
	await page.fill('#storePassword', 'secret-store')
	await page.fill('#keyPassword', 'secret-key')
	await page.check('#rememberPasswords')
	await page.uncheck('#online')
	await page.fill('#output', join(temp, 'custom'))
	await page.fill('#packageName', 'com.example.first')
	await choose(second)
	assert.equal(await page.isChecked('#test'), true)
	assert.equal(await page.inputValue('#appkey'), '')
	assert.equal(await page.inputValue('#store'), '')
	assert.equal(await page.inputValue('#keyPassword'), '')
	await page.selectOption('#recentProjects', first)
	await page.waitForFunction(() => document.getElementById('rememberPasswords').checked)
	await page.reload()
	await page.waitForFunction(() => document.getElementById('rememberPasswords').checked)
	assert.equal(await page.isChecked('#sign'), true)
	assert.equal(await page.isChecked('#online'), false)
	assert.equal(await page.inputValue('#packageName'), 'com.example.first')
	assert.equal(await page.inputValue('#output'), join(temp, 'custom'))
	assert.equal(await page.inputValue('#appkey'), 'secret-appkey')
	assert.equal(await page.inputValue('#storePassword'), 'secret-store')
	assert.equal(await page.inputValue('#keyPassword'), 'secret-key')
	assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /secret-/)
	const profile = await app.evaluate(({ app }) => app.getPath('userData'))
	const files = () => readdirSync(profile).filter((n) => n.startsWith('credentials-'))
	assert.equal(files().length, 2)
	for (const name of files())
		assert.equal(readFileSync(join(profile, name)).includes('secret-'), false)
	await page.uncheck('#rememberAppkey')
	await page.uncheck('#rememberPasswords')
	await page.reload()
	await page.waitForSelector('#health.missing')
	assert.equal(files().length, 0)
	assert.equal(await page.inputValue('#appkey'), '')
	assert.equal(await page.inputValue('#keyPassword'), '')
	assert.equal(await page.isChecked('#sign'), true)
})

test('缓存按包名清理并保留测试签名、工具、插件和 SDK 版本记录', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'tao-packx-cache-'))
	const local = join(temp, '.local')
	const build = join(local, 'build/android-uniapp/com.example.demo')
	const archive = join(
		local,
		'downloads/android/5.39/Android-uni-app-x-vapor-SDK@101617-5.39.zip'
	)
	const keep = [
		'android-user/debug.keystore',
		'plugins/demo/package.json',
		'android-sdk/aapt',
		'gradle-home/caches/dep.jar',
		'downloads/android/5.39/sdk.json',
		'downloads/gradle-backup.zip',
		'build/other/info.txt',
		'build/android-uniapp/com.example.demo/notes/keep.txt'
	]
	for (const file of [
		join(build, 'test/native/native.json'),
		archive,
		...keep.map((name) => join(local, name))
	]) {
		mkdirSync(dirname(file), { recursive: true })
		writeFileSync(file, 'demo')
	}
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDER_PATH: join(temp, 'missing'), TAO_PACKX_HOME: temp }
	})
	t.after(async () => {
		await app.close()
		rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
	})
	const page = await app.firstWindow()
	page.setDefaultTimeout(6000)
	await page.waitForSelector('#health.missing')
	await app.evaluate(({ shell, dialog }) => {
		globalThis.removed = []
		dialog.showMessageBox = async () => ({ response: globalThis.confirmRemoval ? 1 : 0 })
		shell.trashItem = async (path) => {
			globalThis.removed.push(path)
		}
	})
	await page.click('#preferences')
	await page.click('#cache')
	await page.waitForSelector('#cacheList:has-text("com.example.demo")')
	const clear = (label) =>
		page.locator('#cacheList > div').filter({ hasText: label }).locator('button').click()
	assert.equal(await page.locator('#cacheList button').count(), 2)
	await clear('com.example.demo')
	await page.waitForSelector('#cacheList:has-text("com.example.demo")')
	assert.deepEqual(await app.evaluate(() => globalThis.removed), [])
	await app.evaluate(() => {
		globalThis.confirmRemoval = true
	})
	await clear('com.example.demo')
	await clear('下载')
	await page.waitForSelector('#cacheList button', { state: 'detached' })
	assert.deepEqual(await app.evaluate(() => globalThis.removed), [join(build, 'test'), archive])
	for (const path of keep) assert.equal(existsSync(join(local, path)), true)
})
