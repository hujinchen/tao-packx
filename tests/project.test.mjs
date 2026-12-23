import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyApk, validatePackage } from '../project.mjs'

const name = 'dev.taopackx.demo'
const manifest = {
	'id': '__UNI__demo',
	'version': { code: '100' },
	'app-android': { distribute: { abiFilters: ['arm64-v8a', 'armeabi-v7a'] } }
}
const info =
	"package: name='dev.taopackx.demo' versionCode='100'\nlaunchable-activity: name='io.dcloud.uniappxv.UniAppActivity'"
const entries = ['app-service.js', 'app-config.js', 'manifest.json', 'bytes/page.bytes']
	.map((path) => 'assets/apps/__UNI__demo/www/' + path)
	.concat(['lib/arm64-v8a/libuniappx.so', 'lib/armeabi-v7a/libuniappx.so'])
	.join('\n')

test('包名限制为合法的分段标识符', () => {
	validatePackage(name)
	for (const bad of ['demo', 'a..b', 'a.3foo', '../../a', 'a.b;echo', '', undefined])
		assert.throws(() => validatePackage(bad))
})
test('匹配发行入口、资源和两种 ABI', () => verifyApk(info, entries, manifest, name))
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
