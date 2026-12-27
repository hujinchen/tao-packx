import test from 'node:test'
import assert from 'node:assert/strict'
import {
	mkdtempSync,
	mkdirSync,
	writeFileSync,
	readFileSync,
	rmSync,
	existsSync,
	renameSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import plist from 'plist'
import { Resvg } from '@resvg/resvg-js'
import { iosIconSlots, projectInfo } from '../project.mjs'
import { prepareUniAppIos, verifyUniAppIos } from '../ios/uniapp.mjs'
import { importUniAppPlugin } from '../uniapp-plugins.mjs'

function write(path, body) {
	mkdirSync(dirname(path), { recursive: true })
	writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body))
}

function fixture(t, plus = {}) {
	const dir = mkdtempSync(join(tmpdir(), 'taopackx-traditional-ios-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const sdkPath = join(dir, 'sdk')
	const hello = join(sdkPath, 'HBuilder-Hello')
	const project = join(dir, 'project')
	const manifest = {
		'appid': '__UNI__123',
		'versionCode': '100',
		'versionName': '1.0',
		'app-plus': plus
	}
	write(join(project, 'manifest.json'), manifest)
	const resources = join(project, 'unpackage/resources', manifest.appid)
	write(join(resources, 'www/manifest.json'), {
		id: manifest.appid,
		name: '项目',
		version: { code: 100, name: '1.0' }
	})
	for (const js of ['app-service.js', 'app-config.js']) write(join(resources, 'www', js), '')
	write(
		join(hello, 'HBuilder-Hello.xcodeproj/project.pbxproj'),
		'INFOPLIST_FILE = "HBuilder/HBuilder-Info.plist";'
	)
	write(join(hello, 'HBuilder/HBuilder-Info.plist'), plist.build({ CFBundleExecutable: 'app' }))
	write(
		join(hello, 'HBuilder/Pandora/control.xml'),
		'<HBuilder debug="true" syncDebug="true"><apps><app appid="demo" /></apps></HBuilder>'
	)
	write(join(hello, 'HBuilder/Pandora/apps/demo/www/index.html'), '')
	write(
		join(hello, 'Podfile'),
		"platform :ios, '13.0'\nuniapp_subspecs = [ 'Core' ]\ntarget 'HBuilder' do\n  pod 'uniapp', :path => '..', :subspecs => uniapp_subspecs\nend"
	)
	write(join(sdkPath, 'uniapp.podspec'), '')
	mkdirSync(join(sdkPath, 'SDK'))
	return {
		project,
		manifest,
		resources,
		sdkPath,
		appKey: 'test-key',
		bundle: 'com.example.app',
		workspace: dir
	}
}

test('iOS 保留不同用途的同尺寸图标，并在 SDK 副本中生成完整图标目录', (t) => {
	const ios = { iphone: {}, ipad: {} }
	const args = fixture(t, { distribute: { icons: { ios } } })
	const catalog = 'Assets.xcassets/AppIcon.appiconset'
	write(join(args.sdkPath, 'HBuilder-Hello', catalog, 'Contents.json'), { images: [] })
	for (const [key, device, points, scale] of iosIconSlots) {
		const size = points * scale
		const file = key + '.png'
		if (key === 'appstore') ios.appstore = file
		else ios[device][key.split('.')[1]] = file
		const color = key === 'iphone.app@2x' ? 'blue' : 'red'
		const image = new Resvg(
			`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" fill="${color}"/></svg>`,
			{ font: { loadSystemFonts: false } }
		)
		writeFileSync(join(args.project, file), image.render().asPng())
	}
	const icons = projectInfo(args.project, args.manifest).icons.ios
	const { hello } = prepareUniAppIos({ ...args, icons })
	const dir = join(hello, catalog)
	const { images } = JSON.parse(readFileSync(join(dir, 'Contents.json')))
	assert.equal(images.length, 18)
	for (const [size, scale, file] of [
		['60x60', '2x', 'iphone.app@2x.png'],
		['40x40', '3x', 'iphone.spotlight@3x.png'],
		['83.5x83.5', '2x', 'ipad.proapp@2x.png'],
		['1024x1024', '1x', 'appstore.png']
	]) {
		const item = images.find((image) => image.size === size && image.scale === scale)
		assert.deepEqual(
			readFileSync(join(dir, item.filename)),
			readFileSync(join(args.project, file))
		)
	}
})

test('普通 uni-app iOS 在 HBuilder-Hello 副本替换资源、清理调试项和校验 IPA', (t) => {
	const args = fixture(t)
	assert.throws(() => prepareUniAppIos({ ...args, appKey: '' }), /AppKey/)
	assert.throws(() => prepareUniAppIos({ ...args, bundle: '../escape' }), /Bundle ID/)
	const plan = prepareUniAppIos(args)
	const app = dirname(plan.plistPath)
	const info = plist.parse(readFileSync(plan.plistPath, 'utf8'))
	assert.equal(info.dcloud_appkey, args.appKey)
	assert.equal(info.CFBundleIdentifier, args.bundle)
	assert.equal(info.CFBundleVersion, '100')
	assert.equal(existsSync(join(app, 'Pandora/apps/demo')), false)
	assert.equal(existsSync(join(args.sdkPath, 'HBuilder-Hello/HBuilder/Pandora/apps/demo')), true)
	assert.doesNotMatch(readFileSync(join(app, 'Pandora/control.xml'), 'utf8'), /debug/i)
	verifyUniAppIos(app, info, plan, args.bundle, args.appKey)
	assert.throws(() => verifyUniAppIos(app, info, plan, args.bundle, 'wrong-key'), /AppKey/)
	write(join(app, 'Pandora/control.xml'), '<HBuilder appid="wrong" />')
	assert.throws(() => verifyUniAppIos(app, info, plan, args.bundle, args.appKey), /AppID/)
})

test('普通 uni-app iOS 通过 SDK 的本地 Pod 引入登录、定位、分享、支付、扫码、相机、视频、实人认证和原生插件', (t) => {
	const id = 'lemonjk-FileSelect'
	const weixin = { appid: 'wx-test', UniversalLinks: 'https://example.com/weixin/' }
	const args = fixture(t, {
		modules: {
			'OAuth': {},
			'FacialRecognitionVerify': {},
			'Camera': {},
			'Record': {},
			'Share': {},
			'Barcode': {},
			'VideoPlayer': {},
			'Geolocation': {},
			'Webview-x5': {},
			'Payment': {}
		},
		distribute: {
			ios: {
				privacyDescription: { NSCameraUsageDescription: '扫码' },
				capabilities: {
					entitlements: {
						'com.apple.developer.associated-domains': ['applinks:example.com']
					}
				}
			},
			sdkConfigs: {
				oauth: { univerify: { appid: 'provider' } },
				geolocation: { system: {} },
				payment: { weixin, alipay: { scheme: 'alix123' } },
				share: { weixin }
			}
		},
		nativePlugins: { [id]: { custom: 'abc' } }
	})
	const root = join(args.workspace, 'offline', id)
	assert.throws(() => prepareUniAppIos(args), /lemonjk-FileSelect/)
	const risk = prepareUniAppIos({ ...args, allowMissingPlugins: true })
	assert.equal(risk.plugins.nativePlugins.length, 0)
	assert.ok(risk.plugins.skipped.some((issue) => issue.includes(id)))
	write(join(root, 'package.json'), {
		id,
		_dp_type: 'nativeplugin',
		_dp_nativeplugin: {
			ios: {
				'plugins': [{ name: id, type: 'module', class: 'LocalFilePicker' }],
				'parameters': { custom: { key: 'custom:token' } },
				'dependencies-pods': [{ name: 'SVGKit', version: '2.1.0' }],
				'frameworks': ['UIKit.framework']
			}
		}
	})
	write(join(root, 'ios/libFiles.a'), 'static archive')
	write(join(root, 'ios/Files.bundle/file.txt'), 'hello')
	write(join(root, 'ios/Info.plist'), plist.build({ NSPhotoLibraryUsageDescription: '选文件' }))
	importUniAppPlugin(args.project, {
		id,
		platform: 'ios',
		workspace: args.workspace,
		folder: root
	})
	const plan = prepareUniAppIos(args)
	const pods = readFileSync(join(plan.hello, 'Podfile'), 'utf8')
	for (const pod of [
		'Oauth-Univerify',
		'Payment-Wechat',
		'Payment-AliPay',
		'Share-Wechat-PaySDK',
		'Geolocation',
		'Barcode',
		'CameraGallery',
		'Video',
		'FacialRecognitionVerify',
		id
	])
		assert.ok(pods.includes(pod), pod)
	assert.doesNotMatch(pods, /Webview-x5/)
	const podspec = JSON.parse(
		readFileSync(join(plan.hello, 'PackXPlugins', id, id + '.podspec.json'))
	)
	assert.deepEqual(podspec.vendored_libraries, ['libFiles.a'])
	assert.deepEqual(podspec.dependencies, { SVGKit: ['2.1.0'] })
	assert.deepEqual(podspec.frameworks, ['UIKit'])
	assert.deepEqual(podspec.resources, ['Files.bundle'])
	const info = plist.parse(readFileSync(plan.plistPath, 'utf8'))
	assert.equal(info.NSCameraUsageDescription, '扫码')
	assert.equal(info.NSPhotoLibraryUsageDescription, '选文件')
	assert.equal(info.custom.token, 'abc')
	assert.equal(info.dcloud_uniplugins[0].plugins[0].name, id)
	assert.deepEqual(
		plist.parse(readFileSync(plan.entitlementFile, 'utf8'))[
			'com.apple.developer.associated-domains'
		],
		['applinks:example.com']
	)
	const app = dirname(plan.plistPath)
	write(join(app, 'app'), 'LocalFilePicker')
	verifyUniAppIos(app, info, plan, args.bundle, args.appKey)
	assert.throws(
		() =>
			verifyUniAppIos(
				app,
				{ ...info, dcloud_uniplugins: [] },
				plan,
				args.bundle,
				args.appKey
			),
		/注册/
	)
	write(join(app, 'app'), 'empty')
	assert.throws(() => verifyUniAppIos(app, info, plan, args.bundle, args.appKey), /实现/)
})

test('iOS 基座兼容官方 SDK 根目录 control.xml，启用文件共享并核对调试标记', (t) => {
	const args = fixture(t)
	const src = join(args.sdkPath, 'HBuilder-Hello/HBuilder')
	renameSync(join(src, 'Pandora/control.xml'), join(src, 'control.xml'))
	const plan = prepareUniAppIos({ ...args, debugBase: true })
	const app = dirname(plan.plistPath)
	const info = plist.parse(readFileSync(plan.plistPath, 'utf8'))
	assert.equal(info.UIFileSharingEnabled, true)
	verifyUniAppIos(app, info, plan, args.bundle, args.appKey)
	assert.throws(
		() => verifyUniAppIos(app, info, { ...plan, debugBase: false }, args.bundle, args.appKey),
		/调试配置/
	)
	const release = prepareUniAppIos(args)
	assert.doesNotMatch(
		readFileSync(join(dirname(release.plistPath), 'control.xml'), 'utf8'),
		/debug/i
	)
})

test('普通 iOS 从本地读取 UniPush 配置，按描述文件写入推送环境', (t) => {
	const args = fixture(t, { modules: { Push: {} } })
	const getui = { appid: 'push', appkey: 'demo', appsecret: 'test' }
	write(join(args.project, 'Info.plist'), plist.build({ getui, UIBackgroundModes: ['audio'] }))
	assert.throws(() => prepareUniAppIos(args), /aps-environment/)
	const plan = prepareUniAppIos({ ...args, sign: { aps: 'production' } })
	assert.match(readFileSync(join(plan.hello, 'Podfile'), 'utf8'), /Push-UniPush/)
	const info = plist.parse(readFileSync(plan.plistPath, 'utf8'))
	assert.deepEqual(info.getui, getui)
	assert.deepEqual(info.UIBackgroundModes, ['audio', 'remote-notification'])
	assert.equal(
		plist.parse(readFileSync(plan.entitlementFile, 'utf8'))['aps-environment'],
		'production'
	)
})

test('普通 iOS 根据项目配置补回调、域名和一键登录，只复制插件运行资源', (t) => {
	const weixin = { appid: 'wxDemo', UniversalLinks: 'https://example.com/pay/' }
	const sdkConfigs = { oauth: { univerify: {} }, payment: { alipay: {}, weixin } }
	const args = fixture(t, {
		modules: { OAuth: {}, Payment: {} },
		distribute: { sdkConfigs, ios: { urltypes: 'other,alix123' } }
	})
	write(join(args.project, 'nativeResources/android/manifestPlaceholders.json'), {
		GY_APP_ID: 'local-login'
	})
	const www = join(args.resources, 'www')
	for (const file of [
		'readme.md',
		'utssdk/app-ios/config.json',
		'components/a.uvue',
		'static/img.png',
		'index.js'
	])
		write(join(www, 'uni_modules/demo', file), 'test')
	const plan = prepareUniAppIos(args)
	const app = dirname(plan.plistPath)
	const info = plist.parse(readFileSync(plan.plistPath, 'utf8'))
	assert.equal(info.DCloudConfig.univerify.appid, 'local-login')
	assert.deepEqual(
		info.CFBundleURLTypes.find((t) => t.CFBundleURLName === 'alixpay').CFBundleURLSchemes,
		['alix123']
	)
	assert.equal(
		info.CFBundleURLTypes.flatMap((t) => t.CFBundleURLSchemes).filter((s) => s === 'alix123')
			.length,
		1
	)
	assert.deepEqual(
		plist.parse(readFileSync(plan.entitlementFile, 'utf8'))[
			'com.apple.developer.associated-domains'
		],
		['applinks:example.com']
	)
	const copied = join(app, 'Pandora/apps', args.manifest.appid, 'www/uni_modules/demo')
	assert.ok(existsSync(join(copied, 'static/img.png')) && existsSync(join(copied, 'index.js')))
	for (const file of ['readme.md', 'utssdk/app-ios/config.json', 'components/a.uvue']) {
		assert.ok(existsSync(join(www, 'uni_modules/demo', file)))
		assert.equal(existsSync(join(copied, file)), false)
	}
	verifyUniAppIos(app, info, plan, args.bundle, args.appKey)
	assert.throws(
		() =>
			verifyUniAppIos(app, { ...info, CFBundleURLTypes: [] }, plan, args.bundle, args.appKey),
		/回调/
	)
	assert.throws(
		() => verifyUniAppIos(app, { ...info, DCloudConfig: {} }, plan, args.bundle, args.appKey),
		/一键登录/
	)
	sdkConfigs.payment.weixin.UniversalLinks = 'http://invalid.test'
	assert.throws(() => prepareUniAppIos(args), /HTTPS/)
})
