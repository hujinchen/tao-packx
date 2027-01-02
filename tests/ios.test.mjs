import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import plist from 'plist'
import {
	vaporIosPlan,
	prepareIos,
	signingInfo,
	profileBundle,
	mergePlist,
	checkXcode,
	resolveIosModules
} from '../ios.mjs'
import { writeProject } from '../ios/xcode.mjs'
import { readPlist } from '../ios/modules.mjs'
import { vaporAndroidPlan } from '../native.mjs'
import { readExport, projectInfo } from '../project.mjs'

test('Vapor iOS 只注册选中的服务，共用微信回调并保留已有配置', () => {
	const wx = { appid: 'wx123', universalLink: 'https://example.com/wx/' }
	const info = {
		CFBundleURLTypes: [{ CFBundleURLName: 'Alipay', CFBundleURLSchemes: ['custompay'] }]
	}
	const entitlements = { 'com.apple.developer.associated-domains': ['applinks:other.test'] }
	const { selected, registry } = resolveIosModules(
		{
			'uni-getLocation': {},
			'uni-payment': { alipay: {}, wxpay: wx },
			'uni-oauth': { weixin: wx },
			'uni-share': { weixin: wx }
		},
		info,
		entitlements
	)
	assert.equal(selected.has('uni-location-tencent'), false)
	assert.ok(selected.has('uni-network'))
	assert.deepEqual(
		registry.providers.map((p) => p.name),
		['system', 'alipay', 'wxpay', 'weixin', 'weixin']
	)
	assert.ok(
		registry.providers.some(
			(p) => p.class === 'UTSSDKModulesDCloudUniOauthWeixinUniOAuthWeixinProviderImpl'
		)
	)
	assert.equal(new Set(registry.hooksClasses).size, 5)
	assert.deepEqual(info.WeChat, wx)
	assert.deepEqual(
		info.CFBundleURLTypes.map((x) => x.CFBundleURLSchemes),
		[['custompay'], ['wx123']]
	)
	assert.deepEqual(entitlements['com.apple.developer.associated-domains'], [
		'applinks:other.test',
		'applinks:example.com'
	])
	assert.throws(
		() =>
			resolveIosModules({
				'uni-payment': { wxpay: wx },
				'uni-share': { weixin: { ...wx, appid: 'wxother' } }
			}),
		/一致/
	)
	assert.throws(
		() =>
			resolveIosModules({ 'uni-oauth': { weixin: { ...wx, universalLink: 'http://test' } } }),
		/HTTPS/
	)
	assert.throws(() => resolveIosModules({ 'uni-payment': {} }), /服务提供商/)
	assert.throws(() => resolveIosModules({ 'uni-oauth': { other: {} } }), /未适配/)
	assert.throws(() => resolveIosModules({ 'uni-push': {} }), /uni-push.appid/)
	const pay = {}
	const ali = resolveIosModules({ 'uni-payment': { alipay: {} } }, pay, {}, '__UNI__123')
	assert.equal(ali.selected.has('uni-payment-wxpay'), false)
	assert.equal(pay.CFBundleURLTypes[0].CFBundleURLSchemes[0], 'alixUNI123')
})

test('Vapor iOS 个验、实人认证和推送按模块合并配置，保留已有的推送参数及权限说明', () => {
	const info = {
		NSCameraUsageDescription: '核验身份',
		UIBackgroundModes: ['audio'],
		getui: { appKey: 'key', appSecret: 'secret' }
	}
	const plan = resolveIosModules(
		{
			'uni-verify': { appid: 'login' },
			'uni-facialRecognitionVerify': {},
			'uni-push': { appid: 'push' }
		},
		info
	)
	assert.ok(plan.selected.has('uni-network'))
	assert.ok(plan.selected.has('uni-facialVerify'))
	assert.ok(plan.registry.hooksClasses.includes('UTSSDKModulesDCloudUniPushHookProxy'))
	assert.deepEqual(info.getui, { appid: 'push', appKey: 'key', appSecret: 'secret' })
	assert.deepEqual(info.geyan, { appid: 'login' })
	assert.equal(info.NSCameraUsageDescription, '核验身份')
	assert.deepEqual(info.UIBackgroundModes, ['audio', 'remote-notification'])
	assert.ok(info.NSUserNotificationsUsageDescription)
	assert.throws(() => resolveIosModules({ 'uni-push': { appid: 'x', appkey: 'y' } }), /appSecret/)
	assert.throws(() => resolveIosModules({ 'uni-push': { fcm: {} } }), /app-android/)
	assert.throws(() => resolveIosModules({ 'uni-verify': {} }), /geyan.appid/)
	const other = {}
	resolveIosModules({ 'uni-facialVerify': {} }, other)
	assert.ok(other.NSCameraUsageDescription)
	assert.equal(other.getui, undefined)
	assert.equal(other.geyan, undefined)
})

test('Vapor 5.42 按组件及间接依赖生成 iOS 注册表，保留热更新实现', () => {
	const { selected, registry } = resolveIosModules({
		'uni-movable': {},
		'uni-scanCode': {},
		'uni-canvas-dom2': {},
		'uni-showLoading': {},
		'uni-editor': {},
		'uni-video': {},
		'uni-live-player': {},
		'uni-live-pusher': {},
		'uni-install-wgt': {}
	})
	assert.ok(!selected.has('uni-movable'))
	for (const key of [
		'uni-install-wgt',
		'uni-zstd-decompress',
		'uni-fileSystemManager',
		'uni-web-view',
		'uni-camera',
		'uni-loading'
	])
		assert.ok(selected.has(key), key)
	assert.deepEqual(
		registry.components.map((c) => c.delegateClass).sort(),
		[
			'Camera',
			'Canvas',
			'Input',
			'LivePlayer',
			'LivePusher',
			'Loading',
			'Textarea',
			'Video',
			'WebView'
		].map((name) => 'Uni' + name + 'ElementRegister')
	)
	assert.ok(registry.hooksClasses.includes('UTSSDKModulesDCloudUniBarcodeScanningAppHookProxy'))
	assert.ok(resolveIosModules({ 'uni-phoneContact': {} }).selected.has('uni-media'))
	for (const key of [
		'uni-createIntersectionObserver',
		'uni-createRequestPermissionListener',
		'uni-installApk',
		'uni-requestSystemPermission',
		'uni-weixin-common'
	])
		assert.throws(() => resolveIosModules({ [key]: {} }), /Android 模块/)
	assert.deepEqual(
		resolveIosModules().registry.components.map((c) => c.delegateClass),
		['UniInputElementRegister', 'UniTextareaElementRegister']
	)
})

test('Vapor iOS 苹果登录、高德定位和微信商家转账分别使用自己的配置', () => {
	const info = {}
	const entitlements = {}
	const { registry } = resolveIosModules(
		{ 'uni-oauth': { apple: {} }, 'uni-location': { amap: { key: 'demo' } } },
		info,
		entitlements
	)
	assert.equal(info.AMapAPIKey, 'demo')
	assert.equal(info.WeChat, undefined)
	assert.deepEqual(entitlements['com.apple.developer.applesignin'], ['Default'])
	assert.deepEqual(
		registry.providers.map((p) => p.class),
		[
			'UTSSDKModulesDCloudUniOauthAppleUniOAuthAppleProviderImpl',
			'UTSSDKModulesDCloudUniLocationAmapUniLocationAmapProviderImpl'
		]
	)
	assert.throws(() => resolveIosModules({ 'uni-location': { amap: {} } }), /amap.key/)
	const wx = { appid: 'wx123', universalLink: 'https://example.com/wx/' }
	const transfer = resolveIosModules({ 'uni-requestMerchantTransfer': wx }, info, entitlements)
	assert.deepEqual(info.WeChat, wx)
	assert.ok(
		transfer.registry.hooksClasses.includes(
			'UTSSDKModulesDCloudUniRequestMerchantTransferWxpayManagerHookProxy'
		)
	)
	assert.equal(transfer.registry.providers.length, 0)
})

test('Vapor iOS 按媒体模块补齐用途说明，保留自定义文案和文件共享设置', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'packx-media-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const info = {}
	vaporIosPlan(dir, {}, {}, info)
	assert.deepEqual(info, {})
	vaporIosPlan(
		dir,
		{
			'app-ios': {
				distribute: {
					modules: { 'uni-chooseMedia': {} },
					privacyDescription: { NSCameraUsageDescription: '拍摄报销凭证' },
					capabilities: { plists: { UIFileSharingEnabled: true } }
				}
			}
		},
		{},
		info
	)
	assert.equal(info.NSCameraUsageDescription, '拍摄报销凭证')
	assert.equal(info.UIFileSharingEnabled, true)
	assert.ok(info.NSMicrophoneUsageDescription)
	assert.ok(info.NSPhotoLibraryUsageDescription)
	assert.ok(info.NSPhotoLibraryAddUsageDescription)
})

test('Vapor iOS 选点补齐地图与定位，预检识别项目 plist 和缺失的隐私用途', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'packx-location-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const modules = { 'uni-chooseLocation': {} }
	const distribute = { modules }
	const source = { 'app-ios': { distribute } }
	assert.throws(() => vaporIosPlan(dir, source), /tencent.key/)
	modules['uni-map'] = { tencent: { key: 'demo' } }
	assert.throws(() => vaporIosPlan(dir, source), /NSLocationWhenInUseUsageDescription/)
	const info = {}
	distribute.privacyDescription = { NSLocationWhenInUseUsageDescription: '用于选点' }
	const plan = vaporIosPlan(dir, source, {}, info)
	assert.equal(info.TencentLBSAPIKey, 'demo')
	assert.ok(plan.selected.has('uni-map-tencent'))
	assert.ok(plan.selected.has('uni-location-system'))
	assert.ok(plan.registry.components.some((p) => p.delegateClass === 'UniMapElementRegister'))
	assert.throws(
		() => resolveIosModules({ ...modules, 'uni-location': { tencent: { key: 'other' } } }),
		/一致/
	)
})

test('Vapor 两端读取共享广告配置，兼容平台导出并拒绝缺失或冲突的联盟 ID', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'packx-ad-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const modules = { 'uni-ad': { unionid: ' demo ' } }
	const shared = { app: { distribute: { modules } } }
	const info = {}
	assert.equal(vaporAndroidPlan(dir, shared).ad.unionid, 'demo')
	assert.ok(vaporIosPlan(dir, shared, {}, info).selected.has('uni-ad-dom2'))
	assert.deepEqual(info, { 'uniapp-x': { unionid: 'demo' } })
	const exported = {
		'app': { adid: 'demo', channel: 'test' },
		'app-android': { distribute: { modules: { 'uni-ad-dom2': {} } } }
	}
	assert.deepEqual(vaporAndroidPlan(dir, {}, exported).modules, ['uni-ad'])
	assert.deepEqual(vaporAndroidPlan(dir, shared, exported).ad, {
		unionid: 'demo',
		channel: 'test'
	})
	assert.equal(vaporIosPlan(dir, {}, exported).ad, undefined)
	modules['uni-ad'] = {}
	assert.equal(vaporAndroidPlan(dir, shared).ad, undefined)
	assert.equal(vaporIosPlan(dir, shared).ad, undefined)
	assert.ok(!vaporIosPlan(dir, { 'app-ios': shared.app }).selected.has('uni-ad-dom2'))
	assert.ok(!vaporAndroidPlan(dir, shared).sdkFiles.some((name) => name.startsWith('uni-ad-')))
	modules['uni-ad'] = { unionid: '' }
	assert.throws(() => vaporAndroidPlan(dir, shared), /缺少联盟 ID/)
	assert.throws(() => vaporIosPlan(dir, shared), /缺少联盟 ID/)
	assert.equal(vaporIosPlan(dir, shared, {}, info).ad.unionid, 'demo')
	modules['uni-ad'] = { unionid: 'other' }
	assert.throws(() => vaporAndroidPlan(dir, shared, exported), /联盟 ID 配置不一致/)
	assert.throws(() => vaporIosPlan(dir, shared, {}, info), /联盟 ID 配置不一致/)
	modules['uni-ad'].gdt = {}
	assert.throws(() => vaporIosPlan(dir, shared), /暂不支持渠道/)
})

test(
	'两种 iOS 项目要求 Xcode 26，普通项目还会报告 CocoaPods 的路径和错误',
	{ skip: process.platform !== 'darwin' },
	async (t) => {
		const dir = mkdtempSync(join(tmpdir(), 'packx-xcode-'))
		const path = process.env.PATH
		t.after(() => {
			process.env.PATH = path
			rmSync(dir, { recursive: true, force: true })
		})
		process.env.PATH = dir
		const tool = (name, cmd) =>
			writeFileSync(join(dir, name), '#!/bin/sh\n' + cmd, { mode: 0o755 })
		tool('xcodebuild', 'echo Xcode 16.4')
		for (const classic of [false, true])
			await assert.rejects(checkXcode(classic), /xcodebuild.*16\.4.*Xcode 26/)
		tool('xcodebuild', 'echo Xcode 26.5')
		tool('xcrun', 'exit 0')
		tool('pod', 'echo GemError >&2\nexit 1')
		assert.equal(await checkXcode(false), 'Xcode 26.5')
		await assert.rejects(checkXcode(true), /\/pod --version.*Ruby.*\nGemError/)
	}
)

test('iOS 签名匹配证书私钥、应用标识、有效期和四种分发渠道', () => {
	const certificate = Buffer.from('test certificate')
	const identity = createHash('sha1').update(certificate).digest('hex').toUpperCase()
	const now = Date.now()
	const profile = {
		UUID: '12345678-1234-1234-1234-123456789ABC',
		TeamIdentifier: ['ABCDEFGHIJ'],
		Platform: ['iOS'],
		ApplicationIdentifierPrefix: ['LEGACYPREF'],
		ExpirationDate: new Date(now + 86400000),
		DeveloperCertificates: [certificate.toString('base64')],
		Entitlements: { 'application-identifier': 'LEGACYPREF.com.example.app' }
	}
	const check = (p = profile, bundle = 'com.example.app', ids = identity) =>
		signingInfo(p, bundle, ids, now)
	const withApp = (app) => ({ ...profile, Entitlements: { 'application-identifier': app } })
	assert.equal(profileBundle(profile), 'com.example.app')
	assert.equal(signingInfo(profile, undefined, identity, now).bundle, 'com.example.app')
	assert.deepEqual(check(), {
		bundle: 'com.example.app',
		uuid: profile.UUID,
		team: 'ABCDEFGHIJ',
		identity,
		method: 'app-store-connect'
	})
	assert.throws(() => signingInfo(profile, 'com.example.app', identity, now, true), /App Store/)
	assert.equal(check({ ...profile, ProvisionsAllDevices: true }).method, 'enterprise')
	assert.equal(check({ ...profile, ProvisionedDevices: ['device'] }).method, 'release-testing')
	assert.equal(
		check({ ...profile, Entitlements: { ...profile.Entitlements, 'get-task-allow': true } })
			.method,
		'debugging'
	)
	const wildcard = withApp('LEGACYPREF.com.example.*')
	assert.equal(profileBundle(wildcard), 'com.example.*')
	assert.equal(check(wildcard).identity, identity)
	assert.equal(check(withApp('LEGACYPREF.*')).identity, identity)
	assert.throws(() => check(wildcard, 'com.exampleevil.app'), /不匹配/)
	assert.throws(() => signingInfo(wildcard, undefined, identity, now), /Bundle ID/)
	for (const app of ['ABCDEFGHIJ.com.example.app', 'LEGACYPREF.com.*.app', 'LEGACYPREF.app'])
		assert.throws(() => profileBundle(withApp(app)), /无效/)
	assert.throws(() => check({ ...profile, ExpirationDate: new Date(now - 1) }), /过期/)
	assert.throws(() => check(profile, 'com.other.app'), /不匹配/)
	assert.throws(() => check(profile, 'com.exampleevil.app'), /不匹配/)
	assert.throws(() => check(profile, 'com.example.app', ''), /证书和私钥/)
	assert.throws(() => check({ ...profile, Platform: ['tvOS'] }), /无效/)
	assert.throws(() => check({ ...profile, Entitlements: undefined }), /无效/)
	for (const bundle of ['', '../escape', 'a b.c', 'a.*', 'app', 'a_b.c'])
		assert.throws(() => check(profile, bundle), /Bundle ID/)
})

test('合并 Info.plist 保留嵌套配置并去重数组', () => {
	const value = {
		NSAppTransportSecurity: { NSAllowsArbitraryLoads: false },
		domains: ['a'],
		privacy: [{ type: 'disk' }]
	}
	mergePlist(value, {
		NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
		domains: ['a', 'b'],
		privacy: [{ type: 'disk' }, { type: 'boot' }]
	})
	assert.deepEqual(value, {
		NSAppTransportSecurity: { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: true },
		domains: ['a', 'b'],
		privacy: [{ type: 'disk' }, { type: 'boot' }]
	})
})

function iosFixture(t, modules = {}, libraries = []) {
	const root = mkdtempSync(join(tmpdir(), 'packx-ios-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const project = join(root, 'project')
	const dir = join(root, 'build')
	const sdk = join(root, 'sdk')
	const resources = join(root, 'export/demo')
	const sourceDir = join(sdk, 'ExtApiSrc')
	const manifest = {
		'id': 'demo',
		'name': 'demo',
		'version': { code: 1, name: '1' },
		'uni-app-x': {}
	}
	const put = (folder, name, value) => {
		mkdirSync(folder, { recursive: true })
		writeFileSync(join(folder, name), typeof value === 'string' ? value : plist.build(value))
	}
	put(join(resources, 'www'), 'manifest.json', '{}')
	for (const name of resolveIosModules(modules).selected)
		put(sourceDir, name + '-index.swift', '// demo')
	for (const name of ['UTSOC.h', 'UTSOC.mm']) put(sourceDir, name, '// demo')
	for (const name of [
		'DCloudUTSFoundation',
		'DCloudUniappRuntime',
		'SDWebImage',
		'KSCrash',
		'DCloudUniExtComponent',
		...libraries
	]) {
		const framework = join(sdk, 'libs', name + '.framework')
		put(framework, 'Info.plist', {})
		put(framework, name, 'test static library')
	}
	return { root, project, dir, sdk, resources, sourceDir, manifest, put }
}

test('Vapor iOS 验证导出后新增的推送签名能力，切换模块时隔离依赖和配置', (t) => {
	const modules = {
		'uni-push': { appid: 'push', appKey: 'key', appSecret: 'sample-secret' },
		'uni-verify': { appid: 'login' },
		'uni-facialVerify': {}
	}
	const facial = [
		'AliyunFaceAuthFacade',
		'APBToygerFacade',
		'APPSecuritySDK',
		'BioAuthEngine',
		'DTFIdentityManager',
		'DTFUtility',
		'faceguard',
		'ToygerNative',
		'ToygerService',
		'VerifyNativeAbility'
	]
	const { project, dir, sdk, resources, manifest } = iosFixture(t, modules, [
		...facial,
		'DCloudPermissionCamera',
		'DCloudPermissionPush'
	])
	const generate = (selected, sign) =>
		prepareIos(
			project,
			resources,
			{ ...manifest, 'app-ios': { distribute: { modules: selected } } },
			sdk,
			dir,
			false,
			{},
			sign
		)
	assert.throws(() => generate(modules), /aps-environment/)
	const sign = {
		aps: 'development',
		pushCapabilities: { 'com.apple.developer.networking.wifi-info': true }
	}
	const plan = generate(modules, sign)
	const ext = plan.targets[0],
		app = plan.targets.at(-1)
	assert.equal(plan.needsPods, true)
	assert.deepEqual(JSON.parse(readFileSync(join(dir, 'pods.json'))).targets.DCloudUTSExtAPI, {
		GTCommonSDK: ['3.2.7.0-noidfa'],
		GYSDK: ['3.1.6.0'],
		GTSDK: ['3.1.2.0']
	})
	assert.deepEqual(readPlist(join(dir, 'App.entitlements')), {
		'aps-environment': 'development',
		...sign.pushCapabilities
	})
	for (const name of facial) {
		const path = join(sdk, 'libs', name + '.framework')
		assert.ok(ext.libraries.includes(path), name)
		assert.ok(!app.libraries.includes(path), name)
	}
	for (const name of [
		'TYRZResource',
		'APBToygerFacade',
		'APBToygerFacadeSuitable',
		'BioAuthEngine',
		'ToygerService'
	])
		assert.ok(app.resources.includes(join(sdk, 'Resources', name + '.bundle')), name)
	assert.ok(ext.libraries.includes('System/Library/Frameworks/UserNotifications.framework'))
	assert.ok(ext.libraries.includes('usr/lib/libc++abi.tbd'))
	assert.doesNotMatch(
		readFileSync(join(dir, 'uni-app-x/apps/demo/www/manifest.json'), 'utf8'),
		/sample-secret/
	)
	const off = generate({}, sign)
	assert.equal(off.needsPods, false)
	assert.deepEqual(readPlist(join(dir, 'App.entitlements')), {})
	assert.equal(readPlist(join(dir, 'Info.plist')).getui, undefined)
	assert.doesNotMatch(
		JSON.stringify(off.targets),
		/TYRZResource|AliyunFaceAuthFacade|DCloudPermissionPush|ToygerService/
	)
	assert.doesNotMatch(
		readFileSync(join(dir, 'DCloudUTSExtAPI/uts-config.json'), 'utf8'),
		/UniPushHookProxy/
	)
})

test('Vapor iOS 按类别合并主应用的隐私清单，随静态 SDK 保留它的清单', (t) => {
	const { root, project, dir, sdk, resources, sourceDir, manifest, put } = iosFixture(t)
	const file = 'PrivacyInfo.xcprivacy'
	const api = (reasons) => ({
		NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp',
		NSPrivacyAccessedAPITypeReasons: reasons
	})
	const data = (linked, tracking, purposes) => ({
		NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypePhotosorVideos',
		NSPrivacyCollectedDataTypeLinked: linked,
		NSPrivacyCollectedDataTypeTracking: tracking,
		NSPrivacyCollectedDataTypePurposes: purposes
	})
	const functionality = 'NSPrivacyCollectedDataTypePurposeAppFunctionality'
	const analytics = 'NSPrivacyCollectedDataTypePurposeAnalytics'
	put(project, file, {
		NSPrivacyTracking: true,
		NSPrivacyAccessedAPITypes: [api(['C617.1'])],
		NSPrivacyCollectedDataTypes: [data(true, false, [functionality])]
	})
	put(join(project, 'nativeResources/ios/Resources'), file, {
		NSPrivacyTracking: false,
		NSPrivacyAccessedAPITypes: [api(['C617.1', '3B52.1'])],
		NSPrivacyCollectedDataTypes: [data(false, true, [analytics])]
	})
	const plugin = join(root, 'export/uni_modules/demo/utssdk/app-ios')
	put(join(plugin, 'src'), 'index.swift', '// demo')
	put(plugin, file, { NSPrivacyCollectedDataTypes: [data(false, false, [functionality])] })
	put(sourceDir, file, { NSPrivacyTracking: false })
	const framework = join(sdk, 'libs/SDWebImage.framework')
	put(framework, file, { NSPrivacyAccessedAPITypes: [api(['0A2A.1'])] })
	const { targets } = prepareIos(project, resources, manifest, sdk, dir)
	const app = targets.at(-1)
	assert.deepEqual(
		app.resources.filter((path) => path.endsWith(file)),
		[join(dir, file)]
	)
	assert.deepEqual(readPlist(join(dir, file)), {
		NSPrivacyTracking: true,
		NSPrivacyAccessedAPITypes: [api(['C617.1', '3B52.1'])],
		NSPrivacyCollectedDataTypes: [data(true, true, [functionality, analytics])]
	})
	assert.ok(targets[0].resources.includes(join(sourceDir, file)))
	assert.deepEqual(app.embed, [framework])
	assert.deepEqual(readPlist(join(framework, file)), {
		NSPrivacyAccessedAPITypes: [api(['0A2A.1'])]
	})
})

test('iOS 只读取本次资源，保留 Android 默认入口，生成可区分平台的项目配置', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tao-packx-ios-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	writeFileSync(
		join(dir, 'manifest.json'),
		'{"appid":"__UNI__123","app-ios":{"distribute":{"bundleId":"com.example.ios"}}}'
	)
	assert.equal(projectInfo(dir).bundle, 'com.example.ios')
	assert.equal(projectInfo(dir).packageName, 'dev.taopackx.app__uni__123')
	const root = join(dir, 'unpackage/resources/app-ios/__UNI__123')
	mkdirSync(join(root, 'www/bytes'), { recursive: true })
	writeFileSync(join(root, 'www/app-service.js'), '')
	writeFileSync(join(root, 'www/app-config.js'), '')
	writeFileSync(join(root, 'www/bytes/app.bytes'), '')
	const file = join(root, 'www/manifest.json')
	const manifest = { 'id': '__UNI__123', 'uni-app-x': { vapor: true, compilerVersion: '5.38' } }
	writeFileSync(file, JSON.stringify(manifest))
	assert.deepEqual(readExport(dir, 0, 'ios'), { resources: root, manifest })
	assert.throws(() => readExport(dir, 0), /Android/)
	utimesSync(file, new Date(0), new Date(0))
	assert.throws(() => readExport(dir, Date.now(), 'ios'), /旧包/)
	const target = {
		name: 'PackX',
		sources: [join(dir, '有空格 "name".swift')],
		resources: [],
		libraries: [],
		embed: [],
		depends: [],
		settings: {}
	}
	const path = writeProject(dir, [target], '15.0')
	const debug = writeProject(join(dir, 'debug'), [{ ...target, name: 'UniAppX' }], '15.0')
	assert.match(
		readFileSync(join(debug, 'xcshareddata/xcschemes/PackX-Archive.xcscheme'), 'utf8'),
		/BuildableName="UniAppX.app" BlueprintName="UniAppX"/
	)
	const pbx = readFileSync(join(path, 'project.pbxproj'), 'utf8')
	assert.match(pbx, /SUPPORTED_PLATFORMS.*iphoneos/)
	assert.match(pbx, /PBXSourcesBuildPhase/)
	assert.ok(pbx.includes(JSON.stringify(target.sources[0])))
	assert.match(
		readFileSync(join(path, 'xcshareddata/xcschemes/PackX-Archive.xcscheme'), 'utf8'),
		/ArchiveAction/
	)
})
