import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import AdmZip from 'adm-zip'
import { prepareUniAndroid, verifyUniApk } from '../android-uniapp/native.mjs'
import { builder, host } from '../platform.mjs'
import { projectInfo, projectManifest, sdkDirectory, sdkVersion, uniAppSdk } from '../project.mjs'

function put(file, value = '') {
	mkdirSync(join(file, '..'), { recursive: true })
	writeFileSync(file, value)
}

test('识别普通 uni-app、JSONC manifest 和两种开发工具', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tao-packx-uniapp-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const project = join(root, 'project')
	put(
		join(project, 'manifest.json'),
		'{// comment\n"appid":"__UNI__classic","name":"Vue 示例","versionName":"1.0.0","app-plus":{"distribute":{"android":{"packagename":"com.example.classic"}}},}'
	)
	assert.equal(projectManifest(project).appid, '__UNI__classic')
	assert.equal(projectInfo(project).projectType, 'uni-app')
	assert.equal(projectInfo(project).packageName, 'dev.taopackx.app__uni__classic')

	const hv = join(root, 'HBuilderV')
	put(
		join(hv, 'resources/app/product.json'),
		JSON.stringify({ nameShort: 'HBuilderV', hbuilderxVersion: sdkVersion })
	)
	put(join(hv, 'HBuilderV.exe'))
	assert.equal(builder(hv, host('win32', 'x64'), 'uni-app-x').kind, 'HBuilder V')

	const hx = join(root, 'HBuilderX')
	put(join(hx, 'plugins/about/package.json'), JSON.stringify({ version: sdkVersion }))
	put(join(hx, 'cli.exe'))
	assert.equal(builder(hx, host('win32', 'x64'), 'uni-app').kind, 'HBuilderX')
	assert.throws(
		() => builder(hv, host('win32', 'x64'), 'uni-app'),
		/普通 uni-app 请使用 HBuilderX/
	)
})

test('普通 uni-app APK 禁止解压原生库时提示启动白屏风险', () => {
	const xmltree =
		'E: application (line=87)\n  A: android:extractNativeLibs(0x010104ea)=(type 0x12)0x0'
	assert.throws(() => verifyUniApk({ xmltree }), /uniapp-v8.*白屏.*useLegacyPackaging/)
})

test('传统 Android 和 iOS SDK 必须是完整且匹配的版本', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tao-packx-sdk-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const android = join(root, 'android-5.38.2026112503-alpha')
	put(join(android, 'Readme.txt'), 'HBuilderX 5.38.2026112503-alpha')
	put(join(android, 'SDK/libs/lib.5plus.base-release.aar'))
	put(join(android, 'SDK/libs/uniapp-v8-release.aar'))
	put(join(android, 'SDK/assets/data/dcloud_properties.xml'))
	put(join(android, 'SDK/assets/data/dcloud_control.xml'), '<dcloud_control/>')
	assert.equal(uniAppSdk(android, 'android', sdkVersion), android)
	const ios = join(root, 'ios-5.38.2026112503-alpha')
	put(join(ios, 'Readme.txt'), 'HBuilderX 5.38.2026112503-alpha')
	put(join(ios, 'SDK/placeholder'))
	put(join(ios, 'HBuilder-Hello/Podfile'))
	put(join(ios, 'uniapp.podspec'))
	assert.equal(uniAppSdk(ios, 'ios', sdkVersion), ios)
	assert.equal(
		sdkDirectory(root, 'ios', sdkVersion),
		join(root, '.local/uniapp-sdk/ios', sdkVersion, 'SDK')
	)
	assert.throws(() => uniAppSdk(android, 'android', '5.39.2026120809'), /不匹配/)
})

function androidFixture(t) {
	const root = mkdtempSync(join(tmpdir(), 'tao-packx-android-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	put(join(root, 'SDK/assets/data/dcloud_control.xml'), '<app appid="demo"/>')
	put(join(root, 'SDK/assets/data/dcloud_properties.xml'), '<properties><features/></properties>')
	for (const name of [
		'lib.5plus.base-release',
		'android-gif-drawable',
		'uniapp-v8-release',
		'oaid_sdk',
		'install-apk-release',
		'breakpad-build-release',
		'aps-release',
		'aps-unipush-release',
		'aps-unipush-gp-release',
		'aps-igexin-fcm-release',
		'aps-fcm-release',
		'oauth-univerify-release',
		'oauth-weixin-release',
		'share-weixin-release',
		'payment-weixin-release'
	]) {
		const aar = new AdmZip()
		aar.addFile('name', Buffer.from(name))
		put(join(root, 'SDK/libs', name + '.aar'), aar.toBuffer())
	}
	return {
		project: join(root, '示例项目'),
		sdk: root,
		dir: join(root, 'build'),
		packageName: 'com.example.test',
		manifest: { id: '__UNI__test' }
	}
}

test('普通 Android 使用项目最低版本、目标版本和架构，原生库缺架构时报告冲突', (t) => {
	const args = androidFixture(t)
	const android = { minSdkVersion: 21, targetSdkVersion: '33', abiFilters: ['arm64-v8a'] }
	const source = { 'app-plus': { distribute: { android } } }
	const plan = () => prepareUniAndroid({ ...args, source })
	const data = plan()
	assert.equal(data.minSdk, 21)
	assert.equal(data.targetSdk, 33)
	assert.deepEqual(data.abis, ['arm64-v8a'])
	android.minSdkVersion = 34
	assert.throws(plan, /minSdkVersion.*targetSdkVersion/)
	delete android.minSdkVersion
	assert.equal(plan().minSdk, 21)
	put(join(args.project, 'nativeResources/android/libs/arm64-v8a/libdemo.so'))
	android.abiFilters.push('armeabi-v7a')
	assert.throws(plan, /libdemo.so.*abiFilters.*armeabi-v7a/)
})

test('普通 Android 桌面入口声明应用名，启动动画使用同一个包内图标', (t) => {
	const args = androidFixture(t)
	prepareUniAndroid({ ...args, source: { 'app-plus': {} } })
	const manifest = readFileSync(join(args.dir, 'AndroidManifest.xml'), 'utf8')
	const entry = manifest.match(/<activity\s[^>]*android:name="io\.dcloud\.PandoraEntry"[^>]*>/)[0]
	assert.match(entry, /android:label="@string\/app_name"/)
	assert.match(entry, /android:icon="@mipmap\/taopackx_launcher"/)
	const gradle = readFileSync(
		new URL('../android-uniapp/app/build.gradle', import.meta.url),
		'utf8'
	)
	assert.match(gradle, /resValue 'drawable', 'icon', '@mipmap\/taopackx_launcher'/)
})

test('Android 原生插件的 placeholder 从项目参数取值，兼容原有占位符和 meta-data', (t) => {
	const args = androidFixture(t)
	const id = 'lemonjk-FileSelect'
	const plugin = join(args.project, 'nativeplugins', id)
	const android = {
		plugins: [{ name: id, type: 'module', class: 'FileSelect' }],
		parameters: {
			appid_android: { placeholder: 'LEMONJK_APPID' },
			channel: { type: 'manifestPlaceholders', key: 'CHANNEL' },
			label: { key: 'plugin.label', value: 'test-${label}' }
		}
	}
	put(join(plugin, 'package.json'), JSON.stringify({ id, _dp_nativeplugin: { android } }))
	put(join(plugin, 'android/select.aar'), new AdmZip().toBuffer())
	const params = { appid_android: 'uni.UNI16FA070', channel: 'local', label: 'select' }
	const source = { 'app-plus': { nativePlugins: { [id]: params } } }
	const { placeholders } = prepareUniAndroid({ ...args, source })
	assert.deepEqual(placeholders, { LEMONJK_APPID: params.appid_android, CHANNEL: 'local' })
	const manifest = readFileSync(join(args.dir, 'AndroidManifest.xml'), 'utf8')
	assert.match(manifest, /android:name="plugin\.label" android:value="test-select"/)
	assert.doesNotMatch(manifest, /LEMONJK_APPID/)
})

test('Android 一键登录缺少 ID 时给出配置教程，按提示填写后沿用其他配置', (t) => {
	const args = {
		...androidFixture(t),
		source: {
			'app-plus': {
				modules: { OAuth: {} },
				distribute: { sdkConfigs: { oauth: { univerify: {} } } }
			}
		}
	}
	const path = join(args.project, 'nativeResources/android/manifestPlaceholders.json')

	assert.throws(
		() => prepareUniAndroid(args),
		({ message }) => {
			assert.match(message, /dev\.dcloud\.net\.cn.*一键登录 → 应用管理/s)
			assert.ok(message.includes(path))
			assert.match(message, /重新打包/)
			assert.deepEqual(JSON.parse(message.split('\n').at(-1)), { GY_APP_ID: '' })
			return true
		}
	)
	put(path, JSON.stringify({ GY_APP_ID: 'test-id', existing: 'keep' }))
	const { placeholders } = prepareUniAndroid(args)
	assert.equal(placeholders.GY_APP_ID, 'test-id')
	assert.equal(placeholders.GETUI_APPID, 'test-id')
	assert.equal(placeholders.existing, 'keep')
})

test('Android 微信分享与支付可独立于微信登录，启用登录后共用一个回调入口', (t) => {
	const weixin = { appid: 'wx-test' }
	const sdkConfigs = {
		oauth: { univerify: { appid: 'test-id' } },
		share: { weixin },
		payment: { weixin }
	}
	const plus = { modules: { OAuth: {}, Share: {}, Payment: {} }, distribute: { sdkConfigs } }
	const args = { ...androidFixture(t), source: { 'app-plus': plus } }
	const entry = join(args.dir, 'java/wxapi/WXEntryActivity.java')
	const pay = join(args.dir, 'java/wxapi/WXPayEntryActivity.java')
	const { libraries } = prepareUniAndroid(args)
	assert.ok(!libraries.some((path) => path.endsWith('oauth-weixin-release.aar')))
	assert.match(
		readFileSync(entry, 'utf8'),
		/extends io\.dcloud\.share\.mm\.AbsWXCallbackActivity/
	)
	assert.match(
		readFileSync(pay, 'utf8'),
		/extends io\.dcloud\.feature\.payment\.weixin\.AbsWXPayCallbackActivity/
	)

	sdkConfigs.oauth.weixin = weixin
	prepareUniAndroid(args)
	assert.match(
		readFileSync(entry, 'utf8'),
		/extends io\.dcloud\.feature\.oauth\.weixin\.AbsWXCallbackActivity/
	)
	const manifest = readFileSync(join(args.dir, 'AndroidManifest.xml'), 'utf8')
	assert.equal(manifest.match(/com\.example\.test\.wxapi\.WXEntryActivity/g).length, 1)
})

test('普通 Android 仅在生成调试基座时引入调试库并开启根节点同步', (t) => {
	const args = { ...androidFixture(t), source: { 'app-plus': {} }, debugBase: true }
	const config = join(args.dir, 'assets/data/dcloud_control.xml')
	put(
		join(args.sdk, 'SDK/assets/data/dcloud_control.xml'),
		'<hbuilder><apps><app appid="demo" debug="true"/></apps></hbuilder>'
	)
	assert.throws(() => prepareUniAndroid(args), /debug-server/)
	put(join(args.sdk, 'SDK/libs/debug-server-release.aar'), new AdmZip().toBuffer())
	const debug = prepareUniAndroid(args)
	assert.ok(debug.libraries.some((p) => p.endsWith('debug-server-release.aar')))
	assert.match(
		readFileSync(config, 'utf8'),
		/<hbuilder debug="true" syncDebug="true"><apps><app appid="__UNI__test"\/>/
	)
	const release = prepareUniAndroid({ ...args, debugBase: false })
	assert.ok(!release.libraries.some((p) => p.includes('debug-server')))
	assert.doesNotMatch(readFileSync(config, 'utf8'), /debug/i)
})

test('Android UniPush 替换旧推送注册，和一键登录共存且不依赖声明顺序', (t) => {
	const args = androidFixture(t)
	const path = 'assets/data/dcloud_properties.xml'
	put(
		join(args.sdk, 'SDK', path),
		'<properties><features><feature name="Push"><module name="igexin"/></feature></features></properties>'
	)
	const unipush = { appid: 'push', appkey: 'test', appsecret: 'demo' }
	const sdkConfigs = { oauth: { univerify: { appid: 'login' } }, push: { unipush } }
	for (const modules of [
		{ Push: {}, OAuth: {} },
		{ OAuth: {}, Push: {} }
	]) {
		const source = { 'app-plus': { modules, distribute: { sdkConfigs } } }
		const plan = prepareUniAndroid({ ...args, source })
		assert.equal(plan.placeholders.GETUI_APPID, 'push')
		assert.equal(plan.placeholders.GY_APP_ID, 'login')
		assert.equal(plan.placeholders['plus.unipush.appsecret'], 'demo')
		assert.equal(plan.libraries.filter((p) => p.includes('aps-')).length, 2)
		const xml = readFileSync(join(args.dir, path), 'utf8')
		assert.doesNotMatch(xml, /igexin/)
		assert.match(xml, /module name="unipush".*GTPushService/)
		assert.match(xml, /service name="push"/)
		assert.match(
			readFileSync(join(args.dir, 'AndroidManifest.xml'), 'utf8'),
			/io.dcloud.unipush/
		)
	}
})

test('普通 Android 六厂商按传统 SDK 取库，支持 HBuilderX 的 mi 和项目占位符', (t) => {
	const args = androidFixture(t)
	const native = join(args.project, 'nativeResources/android')
	const unipush = {
		version: '2',
		offline: true,
		appid: 'push',
		appkey: 'key',
		appsecret: 'secret',
		hms: { appid: '111' },
		mi: {},
		honor: { appid: '222' },
		meizu: { appid: 'mz', appkey: 'mk' },
		vivo: { appid: 'v', appkey: 'vk' },
		oppo: { appkey: 'ok', appsecret: 'os' }
	}
	const source = {
		'app-plus': { modules: { Push: {} }, distribute: { sdkConfigs: { push: { unipush } } } }
	}
	const build = () => prepareUniAndroid({ ...args, source })
	assert.throws(build, /XIAOMI_APP_ID/)
	put(
		join(native, 'manifestPlaceholders.json'),
		JSON.stringify({ XIAOMI_APP_ID: 'mi-id', XIAOMI_APP_KEY: 'mi-key' })
	)
	assert.throws(build, /agconnect-services/)
	const agc = JSON.stringify({ client: { package_name: args.packageName, app_id: '111' } })
	put(join(native, 'agconnect-services.json'), agc)
	assert.throws(() => prepareUniAndroid({ ...args, source, packageName: 'com.wrong' }), /包名/)
	const cn = build()
	assert.equal(cn.placeholders.XIAOMI_APP_KEY, 'mi-key')
	assert.equal(cn.placeholders.OPPO_APP_SECRET, 'os')
	assert.equal(cn.channels.length, 6)
	for (const dep of [
		'hwp:3.1.1',
		'xmp:3.3.1',
		'mzp:3.2.3',
		'vivo:3.1.1',
		'oppo:3.3.0',
		'honor:3.6.0'
	])
		assert.ok(
			cn.maven.some((m) => m.endsWith(':' + dep)),
			dep
		)
	assert.ok(!cn.maven.some((m) => m.includes('firebase')))
	assert.match(
		readFileSync(join(args.dir, 'AndroidManifest.xml'), 'utf8'),
		/android.intent.action.oppopush/
	)
	assert.equal(readFileSync(join(args.dir, 'hms/agconnect-services.json'), 'utf8'), agc)
	assert.match(readFileSync(join(args.dir, 'hms/build.gradle'), 'utf8'), /TAO_PACKX_APPKEY/)
	delete unipush.hms
	delete unipush.oppo
	const subset = build()
	assert.ok(!subset.maven.some((m) => m.includes(':oppo:') || m.includes(':hwp:')))
	assert.equal(existsSync(join(args.dir, 'hms/agconnect-services.json')), false)
	assert.doesNotMatch(readFileSync(join(args.dir, 'AndroidManifest.xml'), 'utf8'), /oppopush/)
})

test('普通 Android 海外 UniPush 与独立 FCM 分别选择适配库和消息服务', (t) => {
	const args = androidFixture(t)
	const file = join(args.project, 'nativeResources/android/google-services.json')
	const unipush = { appid: 'push', appkey: 'key', appsecret: 'secret', fcm: {} }
	const sdkConfigs = { push: { unipush }, oauth: { univerify: { appid: 'login' } } }
	const source = { 'app-plus': { modules: { Push: {}, OAuth: {} }, distribute: { sdkConfigs } } }
	const build = () => prepareUniAndroid({ ...args, source })
	assert.throws(build, /google-services/)
	put(
		file,
		JSON.stringify({
			client: [{ client_info: { android_client_info: { package_name: args.packageName } } }]
		})
	)
	assert.throws(() => prepareUniAndroid({ ...args, source, packageName: 'com.wrong' }), /包名/)
	const gp = build()
	assert.ok(gp.libraries.some((p) => p.endsWith('aps-unipush-gp-release.aar')))
	assert.ok(gp.libraries.some((p) => p.endsWith('aps-igexin-fcm-release.aar')))
	assert.ok(
		!gp.libraries.some(
			(p) => p.endsWith('aps-unipush-release.aar') || p.endsWith('aps-fcm-release.aar')
		)
	)
	assert.equal(gp.placeholders.GETUI_APP_ID, 'push')
	assert.equal(gp.placeholders.GETUI_APPID, 'push')
	assert.equal(gp.placeholders.GY_APP_ID, 'login')
	assert.ok(gp.maven.includes('com.getui:sdk-for-gj:4.4.3.17'))
	assert.ok(gp.maven.includes('com.getui.opt:fcm:3.1.2'))
	assert.match(gp.registrationXml, /GTPushService/)
	assert.ok(existsSync(join(args.dir, 'fcm/google-services.json')))
	sdkConfigs.push.fcm = {}
	assert.throws(build, /独立 FCM 不能/)
	delete sdkConfigs.push.unipush
	delete source['app-plus'].modules.OAuth
	const standalone = build()
	assert.equal(standalone.push, false)
	assert.deepEqual(standalone.maven, ['com.google.firebase:firebase-messaging:23.2.1'])
	assert.ok(standalone.libraries.some((p) => p.endsWith('aps-fcm-release.aar')))
	assert.ok(!standalone.libraries.some((p) => p.includes('aps-unipush')))
	assert.match(standalone.registrationXml, /io.dcloud.feature.fcm.FCMPushService/)
	assert.doesNotMatch(standalone.registrationXml, /GTPushService/)
	const xml = readFileSync(join(args.dir, 'AndroidManifest.xml'), 'utf8')
	assert.match(xml, /io.dcloud.feature.aps.fcm.FCMVendorService" tools:node="remove"/)
	assert.match(
		xml,
		/io.dcloud.feature.fcm.FCMVendorService".*com.google.firebase.MESSAGING_EVENT/
	)
	assert.doesNotMatch(xml, /io.dcloud.unipush/)
})

test('普通 Android 只保留内置功能与已启用的服务，项目清单可以移除同名权限', (t) => {
	const args = androidFixture(t)
	const path = 'assets/data/dcloud_properties.xml'
	put(
		join(args.sdk, 'SDK', path),
		`<properties><features>
		<feature name="File" value="core"/>
		<feature name="UI" value="ui"><module name="Navigator" value="nav"/></feature>
		<feature name="Ad" value="unused"/>
		<feature name="Payment"><module name="AliPay" value="unused"/></feature>
		<feature name="Payment"><module name="Payment-Qihoo" value="unused"/></feature>
		<feature name="Push"/>
	</features><services><service name="push"/></services></properties>`
	)
	const aar = new AdmZip()
	aar.addFile('name', Buffer.from('mdid'))
	put(join(args.sdk, 'SDK/libs/msa_mdid_1.0.13.aar'), aar.toBuffer())
	put(
		join(args.project, 'nativeResources/android/manifestPlaceholders.json'),
		'{"GY_APP_ID":"stale"}'
	)
	put(
		join(args.project, 'AndroidManifest.xml'),
		`<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">
		<uses-permission android:name="android.permission.CAMERA" tools:node="remove"/>
	</manifest>`
	)
	const plus = {
		modules: { Camera: {}, Payment: {} },
		distribute: { sdkConfigs: { payment: { weixin: { appid: 'wx' } } } }
	}
	const plan = prepareUniAndroid({ ...args, source: { 'app-plus': plus } })
	const xml = readFileSync(join(args.dir, path), 'utf8')
	assert.match(xml, /name="File".*value="core"/)
	assert.match(xml, /name="Navigator"/)
	assert.doesNotMatch(xml, /unused|[Pp]ush|AliPay/)
	assert.equal(xml.match(/name="Payment"/g).length, 1)
	assert.match(xml, /Payment-Weixin/)
	assert.equal(plan.univerify, false)
	assert.equal(
		plan.libraries.some((p) => p.includes('oaid_sdk')),
		false
	)
	assert.ok(plan.libraries.some((p) => p.includes('msa_mdid')))
	const main = readFileSync(join(args.dir, 'AndroidManifest.xml'), 'utf8')
	assert.match(main, /CAMERA"[^>]*tools:node="remove"/)
	assert.match(main, /READ_PHONE_STATE"[^>]*tools:node="remove"/)
	plus.modules.OAuth = {}
	plus.distribute.sdkConfigs.oauth = { univerify: { appid: 'demo' } }
	const build = () => prepareUniAndroid({ ...args, source: { 'app-plus': plus } })
	assert.deepEqual(build().excludedPermissions, [
		'android.permission.READ_PHONE_STATE',
		'android.permission.MODIFY_PHONE_STATE'
	])
	plus.distribute.android = { permissions: ['android.permission.READ_PHONE_STATE'] }
	const plugin = new AdmZip()
	plugin.addFile(
		'AndroidManifest.xml',
		Buffer.from(
			'<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.MODIFY_PHONE_STATE"/></manifest>'
		)
	)
	put(join(args.project, 'nativeResources/android/libs/demo.aar'), plugin.toBuffer())
	assert.deepEqual(build().excludedPermissions, [])
})
