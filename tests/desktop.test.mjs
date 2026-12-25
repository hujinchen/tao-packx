import test from 'node:test'
import assert from 'node:assert/strict'
import {
	cpSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	mkdirSync,
	renameSync,
	writeFileSync,
	rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { _electron } from 'playwright-core'
import { builder, host, toolchain } from '../platform.mjs'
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

test('Java 启动文件存在但缺少 jvm.cfg 或 Gradle CLI 时，工具链未就绪', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tao-packx-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const platform = host('win32', 'x64')
	const tools = toolchain(root, platform)
	for (const file of [
		...tools.jdkFiles,
		...tools.gradleFiles,
		tools.aapt,
		tools.aapt2,
		tools.zipalign,
		join(tools.tools, 'lib/apksigner.jar'),
		join(root, 'android-sdk/platforms/android-36/android.jar'),
		join(root, 'android-sdk/platform-tools/adb.exe')
	]) {
		mkdirSync(dirname(file), { recursive: true })
		writeFileSync(file, '')
	}
	assert.equal(toolchain(root, platform).ready, true)
	for (const file of [
		join(tools.javaHome, 'lib/jvm.cfg'),
		join(tools.gradle, 'gradle-gradle-cli-9.2.1.jar')
	]) {
		rmSync(file)
		assert.equal(toolchain(root, platform).ready, false)
		writeFileSync(file, '')
	}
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
		await page.fill('#bundle', 'com.example.ios')
		await page.fill('#profile', join(temp, 'app.mobileprovision'))
		assert.equal(await page.innerText('li:nth-child(2)'), '构建并签名 IPA')
		await page.click('#preferences')
		await page.click('#options .primary')
		await page.reload()
		await page.waitForSelector('#health.missing')
		assert.equal(await page.inputValue('#platform'), 'ios')
		assert.equal(await page.inputValue('#bundle'), 'com.example.ios')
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
	await page.click('#sign')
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
	await choose(first)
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
