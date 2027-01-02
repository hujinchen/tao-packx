import test from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { builder, host } from '../platform.mjs'
import { readExport, uniAppSdk } from '../project.mjs'
import { digest, download, officialArchive, ensureVaporSdk, vaporSdk } from '../vapor-sdk.mjs'

const alpha = '5.38.2026112503-alpha'
const stable = '5.39.2026120809'
const future = '5.40.2027010101-alpha'
const prefix = 'https://web-ext-storage.dcloud.net.cn/uni-app-x/sdk/'
function fixture(t) {
	const root = mkdtempSync(join(tmpdir(), 'taopackx-sdk-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	function put(file, content = '') {
		const path = join(root, file)
		mkdirSync(dirname(path), { recursive: true })
		writeFileSync(path, content)
	}
	return { root, put }
}

test('镜像超时或文件不符时换源，官方包也必须通过校验，取消后不重试', async (t) => {
	const { root, put } = fixture(t)
	const zip = join(root, 'gradle.zip')
	put('gradle.zip', 'good')
	const sha256 = await digest(zip)
	const urls = ['https://a.test', 'https://b.test', 'https://official.test']
	const codes = [28, 0, 0, 0, null]
	const calls = []
	const mock = t.mock.method(childProcess, 'spawn', (_, args) => {
		const child = new EventEmitter()
		calls.push(args.at(-1))
		const code = codes.shift()
		if (code === 0) writeFileSync(zip, calls.length === 3 ? 'good' : 'bad')
		queueMicrotask(() => child.emit('close', code))
		return child
	})
	syncBuiltinESMExports()
	t.after(() => {
		mock.mock.restore()
		syncBuiltinESMExports()
	})
	assert.equal(await download(urls, zip, sha256), sha256)
	assert.deepEqual(calls, urls)
	await assert.rejects(download(urls[2], zip, sha256), /SHA-256 校验失败/)
	await assert.rejects(download(urls, zip, sha256), /下载已中断/)
	assert.equal(calls.length, 5)
})

test('正式版和未来的 Alpha 使用工具的实际版本，导出编译器必须一致', (t) => {
	const { root, put } = fixture(t)
	put('hx/cli.exe')
	put('hv/HBuilderV.exe')
	for (const version of [stable, future]) {
		put('hx/plugins/about/package.json', JSON.stringify({ version }))
		put(
			'hv/resources/app/product.json',
			JSON.stringify({ nameShort: 'HBuilderV', hbuilderxVersion: version })
		)
		for (const tool of ['hx', 'hv'])
			assert.equal(
				builder(join(root, tool), host('win32', 'x64'), 'uni-app-x').version,
				version
			)
	}
	const www = 'unpackage/resources/app-android/__UNI__test/www/'
	put(www + 'bytes/main.bytes')
	put(www + 'app-service.js')
	put(www + 'app-config.js')
	put(
		www + 'manifest.json',
		JSON.stringify({
			'id': '__UNI__test',
			'uni-app-x': { vapor: true, compilerVersion: '5.39' }
		})
	)
	const read = (version) => readExport(root, 0, 'android', { appid: '__UNI__test' }, version)
	assert.equal(read(stable).manifest.id, '__UNI__test')
	assert.throws(() => read(alpha), /5\.38.*5\.39/)
})

test('官方索引只取完整版本标题下同平台、同版本的 Vapor 直链', () => {
	const file = 'Android-uni-app-x-vapor-SDK@110001-5.40.zip'
	const html = `<h3>${stable}</h3><a href="${prefix}Android-Vapor/Android-uni-app-x-vapor-SDK@101617-5.39.zip">
	<h3 id="next"><a>#</a> ${future}</h3>
	<a href="${prefix}Android/Android-uni-app-x-SDK@1-5.40.zip">
	<a href="https://example.org/${file}">
	<a href="${prefix}Android-Vapor/${file.replace('5.40', '5.39')}">
	<a href="${prefix}Android-Vapor/${file}">
	<a href="${prefix}iOS-Vapor/UniAppXSDK-iOS-Vapor%405.40.zip">`
	assert.equal(officialArchive(html, 'android', future), file)
	assert.equal(officialArchive(html, 'ios', future), 'UniAppXSDK-iOS-Vapor@5.40.zip')
	assert.equal(officialArchive(html, 'ios', stable), undefined)
	assert.equal(officialArchive(html, 'android', future.replace('-alpha', '')), undefined)
})

test('离线时可共用原 5.38 目录与新版本缓存，不跨版本或平台回退', async (t) => {
	const { root, put } = fixture(t)
	const old = 'Android-uni-app-x-vapor-SDK@101542-5.38'
	const current = 'vapor-sdk/android/' + stable
	for (const dir of [old, current]) {
		put(dir + '/SDK/libs/app-runtime-release.aar')
		for (const name of [
			'auto-register-gradle-plugin',
			'uts-kotlin-gradle-plugin',
			'uts-kotlin-compiler-plugin',
			'auto-register-processor'
		])
			put(dir + '/plugins/' + name + '-1.jar')
	}
	put('vapor-sdk/ios/' + stable + '/ExtApiSrc/UTSOC.mm')
	put('vapor-sdk/ios/' + stable + '/libs/DCloudUniappRuntime.xcframework/Info.plist')
	const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('<h3>其他版本</h3>'))
	assert.equal(await ensureVaporSdk(root, 'android', alpha), join(root, old))
	assert.equal(await ensureVaporSdk(root, 'android', stable), join(root, current))
	assert.equal(await ensureVaporSdk(root, 'ios', stable), join(root, 'vapor-sdk/ios', stable))
	put('vapor-sdk/ios/' + stable + '.packx-installing/partial')
	assert.equal(vaporSdk(root, 'ios', stable).ready, false)
	assert.equal(fetch.mock.callCount(), 0)
	assert.equal(vaporSdk(root, 'ios', alpha).ready, false)
	rmSync(join(root, current, 'plugins/uts-kotlin-compiler-plugin-1.jar'))
	assert.equal(vaporSdk(root, 'android', stable).ready, false)
	await assert.rejects(ensureVaporSdk(root, 'android', future), /未找到.*直链/)
	assert.equal(fetch.mock.callCount(), 1)
})

test('普通 uni-app 解压目录支持新版本，仍拒绝混用旧包', (t) => {
	const { root, put } = fixture(t)
	const name = 'Android-SDK@5.40.123_20270101'
	const alphaName = 'Android-SDK@5.42.82709_20261231'
	for (const path of [
		'libs/lib.5plus.base-release.aar',
		'libs/uniapp-v8-release.aar',
		'assets/data/dcloud_properties.xml',
		'assets/data/dcloud_control.xml'
	]) {
		put(name + '/SDK/' + path)
		put(alphaName + '/SDK/' + path)
	}
	const alphaDir = join(root, alphaName)
	assert.equal(uniAppSdk(alphaDir, 'android', '5.42.2026123009-alpha'), alphaDir)
	assert.throws(() => uniAppSdk(alphaDir, 'android', stable), /不匹配/)
	const sdk = join(root, name)
	assert.equal(uniAppSdk(sdk, 'android', future), sdk)
	assert.throws(() => uniAppSdk(sdk, 'android', stable))
})
