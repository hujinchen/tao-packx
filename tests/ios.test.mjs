import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	vaporIosPlan,
	signingInfo,
	profileBundle,
	mergePlist,
	checkXcode,
	resolveIosModules
} from '../ios.mjs'
import { writeProject } from '../ios/xcode.mjs'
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
	assert.throws(() => resolveIosModules({ 'uni-push': {} }), /未适配/)
	const pay = {}
	const ali = resolveIosModules({ 'uni-payment': { alipay: {} } }, pay, {}, '__UNI__123')
	assert.equal(ali.selected.has('uni-payment-wxpay'), false)
	assert.equal(pay.CFBundleURLTypes[0].CFBundleURLSchemes[0], 'alixUNI123')
})

test('Vapor iOS 按媒体模块补齐用途说明，保留自定义文案和文件共享设置', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'packx-media-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const info = {}
	vaporIosPlan(dir, {}, 'demo', info)
	assert.deepEqual(info, {})
	vaporIosPlan(
		dir,
		{
			modules: { 'uni-chooseMedia': {} },
			privacyDescription: { NSCameraUsageDescription: '拍摄报销凭证' },
			capabilities: { plists: { UIFileSharingEnabled: true } }
		},
		'demo',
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
	assert.throws(() => vaporIosPlan(dir, { modules }), /tencent.key/)
	modules['uni-map'] = { tencent: { key: 'demo' } }
	assert.throws(() => vaporIosPlan(dir, { modules }), /NSLocationWhenInUseUsageDescription/)
	const info = {}
	const plan = vaporIosPlan(
		dir,
		{ modules, privacyDescription: { NSLocationWhenInUseUsageDescription: '用于选点' } },
		'demo',
		info
	)
	assert.equal(info.TencentLBSAPIKey, 'demo')
	assert.ok(plan.selected.has('uni-map-tencent'))
	assert.ok(plan.selected.has('uni-location-system'))
	assert.ok(plan.registry.components.some((p) => p.delegateClass === 'UniMapElementRegister'))
	assert.throws(
		() => resolveIosModules({ ...modules, 'uni-location': { tencent: { key: 'other' } } }),
		/一致/
	)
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

test('合并 Info.plist 保留嵌套权限、URL scheme 和隐私清单并去重', () => {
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
