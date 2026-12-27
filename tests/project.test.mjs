import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectInfo, verifyAndroidSettings, verifyApk, validatePackage } from '../project.mjs'

test('按平台选择可用的应用图标，跳过缺失文件和非应用图标', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'packx-icons-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	for (const file of ['96.jpg', '144.PNG', '180.jpeg', '192.png', '1024.png', 'icon.svg'])
		writeFileSync(join(dir, file), '')
	const icons = {
		android: { hdpi: 'icon.svg', xhdpi: '96.jpg', xxhdpi: '144.PNG', xxxhdpi: '192.png' },
		ios: { appstore: '1024.png', iphone: { 'app@3x': '180.jpeg' } }
	}
	const classic = { 'app-plus': { distribute: { icons } } }
	const { android, ios } = projectInfo(dir, classic).icons
	assert.deepEqual(android.files, {
		xxxhdpi: join(dir, '192.png'),
		xxhdpi: join(dir, '144.PNG'),
		xhdpi: join(dir, '96.jpg')
	})
	assert.equal(android.preview, join(dir, '192.png'))
	assert.deepEqual(android.missing, ['icon.svg'])
	assert.equal(ios.preview, join(dir, '1024.png'))
	assert.equal(ios.files['iphone.app@3x'], join(dir, '180.jpeg'))
	const vapor = {
		'app-android': { distribute: { icons: { xxxhdpi: 'missing.png', xxhdpi: '144.PNG' } } },
		'app-ios': { distribute: { icons: { iphone: icons.ios.iphone } } },
		'app': { distribute: { icons: { android: { xhdpi: '96.jpg' } } } }
	}
	const x = projectInfo(dir, vapor).icons
	assert.equal(x.android.preview, join(dir, '144.PNG'))
	assert.equal(x.android.files.xhdpi, join(dir, '96.jpg'))
	assert.deepEqual(x.android.missing, ['missing.png'])
	assert.equal(x.ios.preview, join(dir, '180.jpeg'))
	icons.android = { hdpi: 'icon.svg' }
	icons.ios = { iphone: { 'notification@2x': '96.jpg' } }
	const empty = projectInfo(dir, classic).icons
	assert.equal(empty.android.preview, undefined)
	assert.equal(empty.ios.preview, undefined)
})

const name = 'dev.taopackx.demo'
const manifest = {
	'id': '__UNI__demo',
	'version': { code: '100', name: '1.0.7' },
	'app-android': { distribute: { abiFilters: ['arm64-v8a', 'armeabi-v7a'] } }
}
const info =
	"package: name='dev.taopackx.demo' versionCode='100' versionName='1.0.7'\nlaunchable-activity: name='io.dcloud.uniappxv.UniAppActivity'"
const entries = ['app-service.js', 'app-config.js', 'manifest.json', 'bytes/page.bytes']
	.map((path) => 'assets/apps/__UNI__demo/www/' + path)
	.concat(['lib/arm64-v8a/libuniappx.so', 'lib/armeabi-v7a/libuniappx.so'])
	.join('\n')

test('包名限制为合法的分段标识符', () => {
	validatePackage(name)
	for (const bad of ['demo', 'a..b', 'a.3foo', '../../a', 'a.b;echo', '', undefined])
		assert.throws(() => validatePackage(bad))
})
test('APK 最低版本、目标版本和架构须与构建配置一致，架构顺序可以不同', () => {
	const plan = { minSdk: 21, targetSdk: 33, abis: ['armeabi-v7a', 'arm64-v8a'] }
	const badge =
		"minSdkVersion:'21'\ntargetSdkVersion:'33'\nnative-code: 'arm64-v8a' 'armeabi-v7a'"
	verifyAndroidSettings(badge, plan)
	verifyAndroidSettings(badge.replace('minSdkVersion', 'sdkVersion'), plan)
	assert.throws(() => verifyAndroidSettings(badge.replace('21', '23'), plan), /minSdkVersion/)
	assert.throws(() => verifyAndroidSettings(badge.replace('33', '36'), plan), /targetSdkVersion/)
	assert.throws(() => verifyAndroidSettings(badge.replace('arm64-v8a', 'x86'), plan), /ABI/)
})
test('匹配发行入口、资源和两种 ABI', () => verifyApk(info, entries, manifest, name))
test('Vapor APK 逐行校验真实文件、字节码和版本名', () => {
	verifyApk(info, entries.replaceAll('\n', '\r\n'), manifest, name)
	assert.throws(() => verifyApk(info.replace('1.0.7', '0.0.1'), entries, manifest, name))
	for (const invalid of [
		entries.replace('app-config.js', 'app-config.js.map'),
		entries.replace('libuniappx.so', 'libuniappx.so.bak'),
		entries.replace('bytes/page.bytes', 'bytes/subfolder/')
	])
		assert.throws(() => verifyApk(info, invalid, manifest, name))
})
test('使用实际 ABI，校验插件 SO 和意外引入的手机状态权限', () => {
	const native = { abis: ['arm64-v8a'], soFiles: ['arm64-v8a/libtest.so'] }
	const one = entries.replace('armeabi-v7a', 'ignored') + '\nlib/arm64-v8a/libtest.so'
	verifyApk(info, one, manifest, name, native)
	assert.throws(() => verifyApk(info, entries, manifest, name, native))
	const extra = info + "\nuses-permission: name='android.permission.READ_PHONE_STATE'"
	assert.throws(() => verifyApk(extra, one, manifest, name, native))
	verifyApk(extra, one, manifest, name, { ...native, phoneState: true })
})
test('旧版本、调试模式、缺少字节码或任一 ABI 均不交付', () => {
	for (const bad of [
		info.replace('100', '99'),
		info + '\napplication-debuggable',
		info.replace('UniAppActivity', 'MainActivity')
	])
		assert.throws(() => verifyApk(bad, entries, manifest, name))
	for (const missing of entries.split('\n'))
		assert.throws(() => verifyApk(info, entries.replace(missing, ''), manifest, name))
})
