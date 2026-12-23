import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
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
		join(root, 'android-sdk/platform-tools/adb.exe'),
		join(root, 'Android-uni-app-x-vapor-SDK@101542-5.38/SDK/libs/app-runtime-release.aar')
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

test('桌面设置、签名切换、无效路径纠正和失败恢复', async (t) => {
	const temp = mkdtempSync(join(tmpdir(), 'tao-packx-ui-'))
	const app = await _electron.launch({
		args: ['.', '--user-data-dir=' + join(temp, 'profile')],
		env: { ...process.env, HBUILDERV_PATH: join(temp, 'ide'), TAO_PACKX_HOME: temp }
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
	assert.match(await page.innerText('#start'), /配置 HBuilder V/)
	await page.click('#preferences')
	await page.fill('#home', join(temp, 'other'))
	await page.keyboard.press('Escape')
	await page.click('#preferences')
	assert.equal(await page.inputValue('#home'), temp)
	await page.click('#cancel')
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
	await page.click('#preferences')
	await page.fill('#home', temp)
	await page.click('#options .primary')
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
