import test from 'node:test'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import AdmZip from 'adm-zip'
import { prepareNative, verifyRegistration, vaporAndroidPlan } from '../native.mjs'
import { resolveModules } from '../modules.mjs'
import {
	readExport,
	projectInfo,
	verifyDebugBase,
	debugBasePath,
	vaporRuntimeManifest
} from '../project.mjs'

function fixture(t, distribute = {}) {
	const project = mkdtempSync(join(tmpdir(), 'tao-packx 原生-'))
	t.after(() => rmSync(project, { recursive: true, force: true }))
	const root = 'unpackage/resources/app-android/'
	const dir = join(project, 'build/native')
	const put = (name, value) => {
		const path = join(project, name)
		mkdirSync(dirname(path), { recursive: true })
		writeFileSync(
			path,
			typeof value === 'object' && !Buffer.isBuffer(value) ? JSON.stringify(value) : value
		)
	}
	const manifest = {
		'id': '__UNI__123',
		'uni-app-x': { vapor: true, compilerVersion: '5.38' },
		'app-android': { distribute }
	}
	const www = root + manifest.id + '/www/'
	put('manifest.json', { appid: manifest.id })
	put(www + 'manifest.json', manifest)
	put(www + 'app-service.js', '')
	put(www + 'app-config.js', '')
	put(www + 'bytes/app.bytes', '')
	const plugin = (id, name, data) =>
		put(root + 'uni_modules/' + id + '/utssdk/app-android/' + name, data)
	const plan = (source, sdkRoot) => {
		const { resources, manifest } = readExport(project, 0)
		return prepareNative(project, resources, manifest, dir, false, source, sdkRoot)
	}
	return { project, dir, put, plugin, plan }
}

test('导出后立即列出缺少的 Vapor 入口和空字节码目录', (t) => {
	const { project, put } = fixture(t)
	const www = 'unpackage/resources/app-android/__UNI__123/www/'
	rmSync(join(project, www, 'app-config.js'))
	rmSync(join(project, www, 'bytes/app.bytes'))
	put(www + 'app-config.js.map', '{}')
	assert.throws(() => readExport(project, 0), /app-config\.js.*bytes/)
})

test('Vapor 只从安装包移除构建配置，原始导出和运行参数保留', (t) => {
	const { project, dir, plan } = fixture(t, { modules: { 'uni-clipboard': {} } })
	assert.ok(plan().sdkFiles.includes('uni-clipboard-release.aar'))
	assert.equal(
		JSON.parse(readFileSync(join(dir, 'manifest.json')))['app-android'].distribute,
		undefined
	)
	assert.ok(readExport(project, 0).manifest['app-android'].distribute.modules['uni-clipboard'])
	const source = {
		'app': { defaultAppTheme: 'auto', distribute: { key: 'PRIVATE' } },
		'app-ios': { uniStatistics: { enable: true }, distribute: { modules: {} } }
	}
	assert.deepEqual(JSON.parse(vaporRuntimeManifest(source)), {
		'app': { defaultAppTheme: 'auto' },
		'app-ios': { uniStatistics: { enable: true } }
	})
	assert.equal(source.app.distribute.key, 'PRIVATE')
})

test('Vapor Android 按需接入基础广告，保留原始清单并限制库的默认配置', (t) => {
	const { dir, plan, put } = fixture(t)
	const sdkFiles = [
		'uni-ad-dom2-release.aar',
		'uni-ad-splash-release.aar',
		'uniad-native-release.aar'
	]
	assert.ok(sdkFiles.every((name) => !plan().sdkFiles.includes(name)))
	const source = { app: { distribute: { modules: { 'uni-ad': { unionid: 'demo' } } } } }
	const data = plan(source)
	assert.deepEqual(data.modules, ['uni-ad'])
	assert.ok(sdkFiles.every((name) => data.sdkFiles.includes(name)))
	assert.deepEqual(JSON.parse(readFileSync(join(dir, 'manifest.json'))).app, { adid: 'demo' })
	const manifest = readFileSync(join(dir, 'AndroidManifest.xml'), 'utf8')
	assert.match(manifest, /tools:remove="android:usesCleartextTraffic"/)
	assert.match(manifest, /DCloudAdFileProvider" tools:node="remove"/)
	assert.match(manifest, /READ_PHONE_STATE.*tools:node="remove"/)
	const registration =
		'build/generated/utsAutoRegister/release/java/io/dcloud/uts/generated/StaticUTSAutoRegister.java'
	put(registration, '')
	assert.throws(() => verifyRegistration(dir, [], data.ad), /uni-ad 未生成/)
	put(registration, 'IoDcloudUtsUniAdDom2AutoRegister.INSTANCE.registerMethods();')
	verifyRegistration(dir, [], data.ad)
})

test('Android 默认包名只取决于 AppID，未导出的插件不参与构建', (t) => {
	const { project, put, plan } = fixture(t)
	put('manifest.json', '{// demo\n"appid":"__UNI__123"}')
	assert.equal(projectInfo(project).packageName, 'dev.taopackx.app__uni__123')
	put('manifest.json', {
		'appid': '__UNI__123',
		'app-android': { distribute: { packagename: 'com.demo.app' } }
	})
	assert.equal(projectInfo(project).packageName, 'dev.taopackx.app__uni__123')
	put('uni_modules/unused/utssdk/app-android/config.json', 'invalid')
	assert.deepEqual(plan().plugins, [])
	put('static/image/tao-logo.png', '')
	assert.equal(
		projectInfo(project, { appid: '__UNI__A944F1E' }).packageName,
		'dev.taopackx.app__uni__a944f1e'
	)
})

test('Vapor 按项目清单逐项覆盖导出值，插件和本地库不能改写指定的版本和架构', (t) => {
	const { project, plan, plugin } = fixture(t, {
		minSdkVersion: 23,
		targetSdkVersion: 36,
		abiFilters: ['arm64-v8a']
	})
	const android = { minSdkVersion: '21', targetSdkVersion: 32, abiFilters: ['armeabi-v7a'] }
	const source = {
		'app': { distribute: { android } },
		'app-android': { distribute: { targetSdkVersion: '33' } }
	}
	for (const data of [vaporAndroidPlan(project, source), plan(source)]) {
		assert.equal(data.minSdk, 21)
		assert.equal(data.targetSdk, 33)
		assert.deepEqual(data.abis, ['armeabi-v7a'])
	}
	plugin('demo', 'config.json', { minSdkVersion: 24 })
	assert.throws(() => plan(source), /demo.*minSdkVersion 24.*manifest.json.*21/)
	assert.equal(plan({}).minSdk, 24)
	plugin('demo', 'config.json', { minSdkVersion: 21 })
	android.abiFilters.push('arm64-v8a')
	plugin('demo', 'libs/arm64-v8a/libdemo.so', 'test')
	assert.throws(() => plan(source), /libdemo.so.*abiFilters.*armeabi-v7a/)
})

test('读取导出插件、模块依赖、注册、Maven、资源及清单，保留原始文件', (t) => {
	const { plugin, plan, put, dir, project } = fixture(t, {
		permissions: ['android.permission.CAMERA']
	})
	put('AndroidManifest.xml', '<manifest package="com.example"><application/></manifest>')
	put('nativeResources/android/manifestPlaceholders.json', { api_key: 'demo' })
	plugin('demo', 'config.json', {
		minSdkVersion: '26',
		abis: ['arm64-v8a'],
		hooksClass: 'com.demo.Hook',
		components: [{ name: 'demo', class: 'com.demo.View' }],
		dependencies: ['x:y:1.0', { id: 'a:b', source: "implementation('a:b:2.0')" }],
		permissions: ['<uses-permission android:name="android.permission.CAMERA"/>'],
		project: {
			plugins: ['com.demo.build'],
			dependencies: ['com.demo:build:1'],
			repositories: ["maven { url 'https://example.org/repo' }"]
		},
		utsMethodRegister: 'uts.sdk.modules.demo.UniUTSMethodRegister'
	})
	plugin('demo', 'src/index.kt', 'package uts.sdk.modules.demo\nimport uts.sdk.modules.other.*')
	plugin('demo', 'AndroidManifest.xml', '<manifest package="com.demo"><application/></manifest>')
	plugin('other', 'src/index.kt', 'package uts.sdk.modules.other')
	plugin('other', 'config.json', '{// test\n "minSdkVersion":21,}')
	const data = plan()
	assert.deepEqual(data.abis, ['arm64-v8a'])
	assert.equal(data.minSdk, 26)
	assert.equal(data.placeholders.api_key, 'demo')
	assert.ok(data.hooks.includes('com.demo.Hook'))
	assert.equal(data.components[0].class, 'com.demo.View')
	assert.deepEqual(data.repositories, ['https://example.org/repo'])
	const demo = data.plugins.find((p) => p.id === 'demo')
	assert.equal(demo.namespace, 'com.demo')
	assert.deepEqual(demo.depends, ['other'])
	assert.deepEqual(demo.maven, ['x:y:1.0', 'a:b:2.0'])
	assert.deepEqual(demo.classpath, ['com.demo:build:1'])
	assert.match(readFileSync(join(project, 'AndroidManifest.xml'), 'utf8'), /package=/)
	assert.doesNotMatch(readFileSync(data.overlay, 'utf8'), /package=/)
	const main = readFileSync(join(dir, 'AndroidManifest.xml'), 'utf8')
	const entry = main.match(
		/<activity\s[^>]*android:name="io\.dcloud\.uniappxv\.UniAppActivity"[^>]*>/
	)[0]
	assert.match(entry, /android:label="\$\{appName\}"/)
	assert.match(entry, /android:icon="@mipmap\/taopackx_launcher"/)
	assert.equal(main.match(/android.permission.CAMERA/g).length, 1)
	assert.match(main, /READ_PHONE_STATE.*tools:node="remove"/)
	put(
		'build/generated/utsAutoRegister/release/java/io/dcloud/uts/generated/StaticUTSAutoRegister.java',
		''
	)
	assert.throws(() => verifyRegistration(dir, data.plugins), /demo 未生成/)
})

test('去重本地库，读取 AAR 的 JNI、显式权限，检查独立 SO 和 ABI 交集', (t) => {
	const { plugin, plan } = fixture(t)
	const zip = new AdmZip()
	zip.addFile('jni/arm64-v8a/libdemo.so', Buffer.from('demo'))
	zip.addFile(
		'AndroidManifest.xml',
		Buffer.from(
			'<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.READ_PHONE_STATE"/></manifest>'
		)
	)
	plugin('demo', 'libs/demo.aar', zip.toBuffer())
	plugin('demo', 'libs/arm64-v8a/libtest.so', 'test')
	plugin('demo', 'libs/demo.jar', 'jar')
	plugin('other', 'libs/duplicate.jar', 'jar')
	const data = plan()
	assert.equal(data.libraries.length, 2)
	assert.equal(data.phoneState, true)
	assert.deepEqual(data.abis, ['arm64-v8a'])
	assert.deepEqual(data.soFiles.sort(), ['arm64-v8a/libdemo.so', 'arm64-v8a/libtest.so'])
	plugin('other', 'config.json', { abis: ['armeabi-v7a'] })
	assert.throws(plan, /共同 ABI/)
})

test('配置错误给出插件名，拒绝将任意 Gradle 脚本当作依赖', (t) => {
	const { plugin, plan } = fixture(t)
	plugin('bad', 'config.json', '{')
	assert.throws(plan, /bad.*config.json/)
	plugin('bad', 'config.json', { dependencies: [{ source: "implementation 'x:y:1'; extra()" }] })
	assert.throws(plan, /bad.*Maven/)
	plugin('bad', 'config.json', { project: { repositories: ['mavenLocal()'] } })
	assert.throws(plan, /bad.*仓库/)
})

test('官方模块递归补齐依赖并合并同名服务，缺失凭据和冲突配置会停止', () => {
	const data = resolveModules({
		'uni-scanCode': {},
		'uni-share': { weixin: { appid: 'wx' } },
		'uni-oauth': { weixin: { appid: 'wx' } },
		'uni-location': {},
		'uni-payment': { alipay: {} }
	})
	for (const name of [
		'uni-camera',
		'uni-media',
		'nativeobj-preview',
		'uni-location-system',
		'uni-payment-alipay',
		'uni-weixin-common'
	])
		assert.equal(data.sdkFiles.filter((n) => n === name + '-release.aar').length, 1)
	assert.equal(data.providers.length, 4)
	assert.equal(data.placeholders.WX_APPID, 'wx')
	assert.ok(data.hooks.some((n) => n.endsWith('BarcodeScanning.AppHookProxy')))
	assert.throws(() => resolveModules({ 'uni-map': { tencent: {} } }), /key/)
	assert.throws(
		() => resolveModules({ 'uni-network-cronet': {}, 'uni-network-cronet-gms': {} }),
		/Cronet/
	)
	assert.throws(() => resolveModules({ 'uni-oauth': { weixin: {} } }), /appid/)
	assert.throws(() => resolveModules({ 'uni-ad-gdt': {} }), /尚未适配/)
})

test('Vapor 5.42 按需选择定位、画布、后台音频和推流依赖，空广告配置不引入库', (t) => {
	const { plan } = fixture(t, {
		modules: {
			'uni-location': { amap: { key: 'amap-key' }, tencent: { key: 'tx-key' } },
			'uni-ad': {},
			'uni-canvas': {},
			'uni-movable': {},
			'uni-getBackgroundAudioManager': {},
			'uni-live-pusher': {}
		}
	})
	const data = plan()
	assert.equal(data.metadata['com.amap.api.v2.apikey'], 'amap-key')
	assert.equal(data.metadata.TencentMapSDK, 'tx-key')
	assert.deepEqual(
		data.providers.map((p) => p.name),
		['amap', 'tencent']
	)
	assert.equal(
		data.providers[0].class,
		'uts.sdk.modules.DCloudUniLocationAmap.UniLocationAmapProviderImpl'
	)
	for (const name of [
		'uni-location-amap',
		'uni-movable',
		'uni-canvas-component',
		'uni-canvas-dom2'
	])
		assert.ok(data.sdkFiles.includes(name + '-release.aar'), name)
	assert.ok(data.sdkFiles.includes('pldroid-media-streaming-3.1.6.jar'))
	assert.ok(data.maven.includes('com.amap.api:location:11.3.101'))
	assert.ok(data.maven.includes('androidx.media:media:1.7.0'))
	assert.ok(!data.sdkFiles.some((name) => name.startsWith('uni-ad-')))
	assert.throws(() => resolveModules({ 'uni-location': { amap: {} } }), /amap.key/)
	assert.throws(() => resolveModules({ 'uni-ad-gromore-content': {} }), /尚未适配/)
})

test('Vapor Android 一键登录与实人认证按所选 SDK 取库，缺库或注册入口时报错', (t) => {
	const { project, put, dir, plan } = fixture(t, {
		modules: { 'uni-verify': { appid: 'login' }, 'uni-facialRecognitionVerify': {} }
	})
	const sdk = join(project, 'sdk')
	const files = [
		'GY-3.2.7.1-release.aar',
		...['base', 'facade', 'face', 'faceaudio', 'facelanguage', 'wishverify'].map(
			(name) => 'aliyun-' + name + '-2.3.52.aar'
		),
		'Android-AliyunFaceGuard-10060.aar',
		'APSecuritySDK-DeepSec-8.aar'
	]
	for (const name of files) put('sdk/SDK/libs/' + name, '')
	const data = plan(undefined, sdk)
	for (const name of [
		...files,
		'uni-verify-release.aar',
		'uni-network-release.aar',
		'uni-facialVerify-release.aar',
		'facialRecognitionVerify-support-release.aar'
	])
		assert.ok(data.sdkFiles.includes(name), name)
	assert.equal(data.placeholders.GETUI_APPID, 'login')
	assert.equal(data.placeholders.GY_APP_ID, 'login')
	assert.ok(data.maven.includes('com.aliyun.dpa:oss-android-sdk:2.9.11'))
	assert.ok(!data.sdkFiles.includes('uni-push-release.aar'))
	const table =
		'build/generated/utsAutoRegister/release/java/io/dcloud/uts/generated/StaticUTSAutoRegister.java'
	put(table, 'UtsSdkModulesDCloudUniVerifyAutoRegister.INSTANCE.registerMethods()')
	assert.throws(() => verifyRegistration(dir, [], null, data.sdkFiles), /uni-facialVerify 未生成/)
	rmSync(join(sdk, 'SDK/libs', files[0]))
	assert.throws(() => plan(undefined, sdk), /GY-/)
})

test('Vapor Android 六家厂商与 FCM 分开打包，个验 ID 和推送 ID 独立', (t) => {
	const { project, put } = fixture(t)
	const plan = (modules) =>
		vaporAndroidPlan(
			project,
			{ 'app-android': { distribute: { modules } } },
			undefined,
			undefined,
			'dev.example.app'
		)
	const login = { 'uni-verify': { appid: 'login' } }
	const push = {
		appid: 'push',
		hms: { appid: '123' },
		honor: { appid: '789' },
		oppo: { appkey: 'ok', appsecret: 'os' },
		xiaomi: { appid: 'mi', appkey: 'mk' },
		meizu: { appid: 'mz', appkey: 'mzkey' },
		vivo: { appid: 'v', appkey: 'vk' }
	}
	assert.throws(() => plan({ 'uni-verify': {} }), /GY_APP_ID/)
	assert.throws(() => plan({ 'uni-push': { ...push, fcm: {} } }), /不能同时/)
	assert.throws(
		() => plan({ 'uni-push': { appid: 'push', oppo: { appkey: 'ok' } } }),
		/OPPO_APP_SECRET/
	)
	assert.throws(() => plan({ 'uni-push': push }), /agconnect-services/)
	put('nativeResources/android/agconnect-services.json', {
		client: { package_name: 'dev.example.app', app_id: '123' }
	})
	const cn = plan({ ...login, 'uni-push': push })
	assert.equal(cn.placeholders.GETUI_APPID, 'push')
	assert.equal(cn.placeholders.GY_APP_ID, 'login')
	assert.equal(cn.placeholders.OPPO_APP_SECRET, 'os')
	assert.equal(cn.placeholders.XIAOMI_APP_KEY, 'mk')
	for (const name of ['hwp', 'honor', 'oppo', 'vivo', 'xmp', 'mzp'])
		assert.ok(
			cn.maven.some((m) => m.includes(':' + name + ':')),
			name
		)
	assert.ok(!cn.maven.some((m) => m.includes('firebase')))
	assert.equal(cn.maven.filter((m) => m.includes('gtc-dcloud')).length, 1)
	assert.throws(() => plan({ 'uni-push': { ...push, hms: { appid: '333' } } }), /HUAWEI_APP_ID/)
	const gp = { 'uni-push': { appid: 'push' }, 'uni-push-gp': {}, 'uni-push-fcm': {} }
	assert.throws(() => plan(gp), /google-services/)
	put('nativeResources/android/google-services.json', { client: [] })
	assert.throws(() => plan(gp), /包名/)
	put('nativeResources/android/google-services.json', {
		client: [{ client_info: { android_client_info: { package_name: 'dev.example.app' } } }]
	})
	const fcm = plan(gp)
	assert.equal(fcm.fcm, true)
	assert.equal(fcm.maven.filter((m) => m.includes('firebase-messaging')).length, 1)
	assert.ok(!fcm.maven.some((m) => m.includes('gtc-dcloud')))
	assert.ok(plan({ ...login, ...gp }).maven.some((m) => m.includes('gtc-dcloud')))
	assert.deepEqual(gp['uni-push'], { appid: 'push' })
})

test('uni-swiper 仅在 SDK 提供观察器模块时接入对应依赖', (t) => {
	const { project, put, plan } = fixture(t, { modules: { 'uni-swiper': {} } })
	const sdk = join(project, 'sdk')
	const library = 'uni-createIntersectionObserver-release.aar'
	put('sdk/SDK/libs/' + library, '')
	assert.ok(plan(undefined, sdk).sdkFiles.includes(library))
	rmSync(join(sdk, 'SDK/libs', library))
	assert.ok(!plan(undefined, sdk).sdkFiles.includes(library))
})

test('Vapor 基座按需接入调试服务，正式包隔离，文件名遵循 HBuilderX 约定', (t) => {
	const { project, dir, plan } = fixture(t)
	const { resources, manifest } = readExport(project, 0)
	const debug = prepareNative(project, resources, manifest, dir, true)
	assert.ok(debug.sdkFiles.includes('debug-server-release.aar'))
	assert.ok(debug.maven.some((d) => d.includes('leakcanary-android')))
	const path = join(dir, 'AndroidManifest.xml')
	const xml = readFileSync(path, 'utf8')
	assert.match(xml, /DCLOUD_DEBUG/)
	assert.match(xml, /ACCESS_NETWORK_STATE/)
	assert.match(xml, /android.permission.INTERNET/)
	assert.ok(!plan().sdkFiles.includes('debug-server-release.aar'))
	assert.doesNotMatch(readFileSync(path, 'utf8'), /DCLOUD_DEBUG/)
	const service = 'E: service (line=2)\n A: android:name(0x01)="io.dcloud.debug.WebSocketService"'
	const meta =
		'\n E: meta-data (line=3)\n A: android:name(0x01)="DCLOUD_DEBUG"\n A: android:value(0x02)=(type 0x12)0xffffffff'
	verifyDebugBase(service + meta, false, true)
	verifyDebugBase(service, true, true)
	verifyDebugBase('', false, false)
	assert.throws(() => verifyDebugBase(service, false, true), /调试服务/)
	assert.throws(() => verifyDebugBase(service + meta, false, false), /调试服务/)
	for (const [platform, type, file] of [
		['android', 'uni-app-x', 'android_debug_vapor.apk'],
		['android', 'uni-app', 'android_debug.apk'],
		['ios', 'uni-app', 'iOS_debug.ipa'],
		['ios', 'uni-app-x', 'iOS_debug.ipa']
	])
		assert.equal(debugBasePath(project, platform, type), join(project, 'unpackage/debug', file))
})

test('Vapor 定位别名、推送占位符和目标 SDK 在预检与构建中使用相同配置', (t) => {
	const modules = { 'uni-getLocation': { tencent: { key: 'test-key' } }, 'uni-push': {} }
	const distribute = { modules, targetSdkVersion: '35' }
	const { project, put, plan, plugin } = fixture(t, distribute)
	const source = { 'app-android': { distribute } }
	assert.throws(() => vaporAndroidPlan(project, source), /个推 AppID/)
	put('nativeResources/android/manifestPlaceholders.json', { GETUI_APPID: 'push-id' })
	for (const data of [vaporAndroidPlan(project, source), plan()]) {
		assert.equal(data.targetSdk, 35)
		assert.equal(data.metadata.TencentMapSDK, 'test-key')
		assert.equal(data.placeholders.PUSH_APPID, 'push-id')
	}
	assert.equal(vaporAndroidPlan(project, {}).targetSdk, 36)
	assert.equal(vaporAndroidPlan(project, {}).minSdk, 23)
	assert.throws(
		() =>
			vaporAndroidPlan(project, {
				'app-android': { distribute: { abiFilters: 'arm64-v8a' } }
			}),
		/abiFilters/
	)
	assert.equal(
		vaporAndroidPlan(project, { app: { distribute: { android: { targetSdkVersion: 34 } } } })
			.targetSdk,
		34
	)
	plugin('demo', 'config.json', { minSdkVersion: 36 })
	assert.throws(plan, /demo.*minSdkVersion.*targetSdkVersion/)
})

test('命令行在查找开发工具前阻断不支持的编译模式、无效版本和缺失推送参数', (t) => {
	const { project, put } = fixture(t)
	for (const [config, issue] of [
		[{ 'uni-app-x': { vapor: false } }, /启用 uni-app-x.vapor/],
		[{ 'uni-app-x': { 'vapor': true, 'vapor-render-target': 'nativecode' } }, /bytecode/],
		[{ versionCode: '1.5' }, /versionCode/],
		[{ 'app-android': { distribute: { modules: { 'uni-push': {} } } } }, /个推 AppID/],
		[{ 'app-android': { distribute: { targetSdkVersion: 37 } } }, /targetSdkVersion/]
	]) {
		put('manifest.json', { 'appid': 'demo', 'uni-app-x': { vapor: true }, ...config })
		const result = spawnSync(process.execPath, ['packx.mjs', project, '--check'], {
			encoding: 'utf8',
			env: { ...process.env, HBUILDER_PATH: 'missing' }
		})
		assert.equal(result.status, 1)
		assert.match(result.stderr, issue)
	}
})
