import { ensureVaporSdk } from './vapor-sdk.mjs'
import { createHash } from 'node:crypto'
import {
	existsSync,
	statSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
	cpSync,
	copyFileSync,
	rmSync
} from 'node:fs'
import { join, resolve, dirname, basename } from 'node:path'
import { homedir } from 'node:os'
import { parse } from 'jsonc-parser'
import plist from 'plist'
import { run, exportApp } from './platform.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { verifyVaporResources, vaporRuntimeManifest, vaporAd, iosIconSlots } from './project.mjs'
import {
	readPlist,
	podDependencies,
	podfileConfig,
	mergePlist,
	mergePrivacy
} from './ios/modules.mjs'
import { writeProject } from './ios/xcode.mjs'

const capture = { stdio: 'pipe' }

const exec = promisify(execFile)

export async function checkXcode(needsPods = false) {
	if (process.platform !== 'darwin') throw new Error('iOS 本地打包需要 macOS 和 Xcode')
	const locate = (name) =>
		(process.env.PATH || '')
			.split(':')
			.map((dir) => join(dir, name))
			.find(existsSync) || name
	async function check(path, args, hint) {
		const { stdout } = await exec(path, args).catch((error) => {
			const lines = (error.stderr || error.stdout || error.message).trim().split('\n')
			const reason = lines.find((line) => /Error|Could not find/i.test(line)) || lines[0]
			throw new Error(`${path} ${args.join(' ')} 失败。${hint}\n${reason}`)
		})
		return stdout.trim()
	}
	const xcode = locate('xcodebuild')
	const version = (await check(xcode, ['-version'], '请选择完整的 Xcode 安装目录。')).split(
		'\n'
	)[0]
	if (!(Number(version.match(/Xcode (\d+)/)?.[1]) >= 26))
		throw new Error(xcode + ' 当前为 ' + version + '，iOS 需要 Xcode 26 及以上版本')
	await check(xcode, ['-checkFirstLaunchStatus'], '请打开 Xcode 完成首次配置。')
	await check(
		locate('xcrun'),
		['--sdk', 'iphoneos', '--show-sdk-path'],
		'请安装 Xcode 的 iOS 平台组件。'
	)
	if (!needsPods) return version
	const pod = await check(locate('pod'), ['--version'], '请检查 CocoaPods 和 Ruby 运行环境。')
	return version + ' · CocoaPods ' + pod
}

const bundleId = /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/

export function profileBundle(profile) {
	const app = profile?.Entitlements?.['application-identifier']
	const prefixes = profile?.ApplicationIdentifierPrefix
	const prefix = Array.isArray(prefixes) && prefixes[0]
	if (
		typeof prefix !== 'string' ||
		!prefix ||
		typeof app !== 'string' ||
		!app.startsWith(prefix + '.')
	)
		throw new Error('无效的 iOS 描述文件或缺少应用标识权限')
	const pattern = app.slice(prefix.length + 1)
	if (!bundleId.test(pattern) && !/^(?:[a-zA-Z0-9-]+\.)*\*$/.test(pattern))
		throw new Error('描述文件中的 Bundle ID 无效，请重新选择')
	return pattern
}

export function signingInfo(profile, bundle, identities, now = Date.now(), debugBase = false) {
	const pattern = profileBundle(profile)
	const wildcard = pattern.endsWith('*')
	if (bundle === undefined && !wildcard) bundle = pattern
	if (!bundleId.test(bundle ?? ''))
		throw new Error('请填写合法的 Bundle ID，例如 com.example.demo')
	if (wildcard ? !bundle.startsWith(pattern.slice(0, -1)) : bundle !== pattern)
		throw new Error(`描述文件与 Bundle ID 不匹配，描述文件要求 ${pattern}，当前为 ${bundle}`)
	if (!(new Date(profile.ExpirationDate).getTime() > now))
		throw new Error('iOS 描述文件已过期，请重新下载')
	if (
		!/^[\w-]+$/.test(profile.UUID ?? '') ||
		!profile.TeamIdentifier?.[0] ||
		!profile.Platform?.includes('iOS')
	)
		throw new Error('无效的 iOS 描述文件')
	const certificates = (profile.DeveloperCertificates ?? []).map((cert) =>
		createHash('sha1')
			.update(Buffer.isBuffer(cert) ? cert : Buffer.from(cert, 'base64'))
			.digest('hex')
			.toUpperCase()
	)
	const available = Array.isArray(identities) ? identities.join('\n') : String(identities ?? '')
	const identity = certificates.find((sha) => available.includes(sha))
	if (!identity)
		throw new Error('钥匙串中没有与描述文件匹配的有效签名证书和私钥，请先在钥匙串访问中导入')
	const method = profile.Entitlements['get-task-allow']
		? 'debugging'
		: profile.ProvisionsAllDevices
			? 'enterprise'
			: profile.ProvisionedDevices?.length
				? 'release-testing'
				: 'app-store-connect'
	if (debugBase && method === 'app-store-connect')
		throw new Error('自定义调试基座无法使用 App Store 描述文件，请使用可在真机安装的描述文件')
	return { bundle, uuid: profile.UUID, team: profile.TeamIdentifier[0], identity, method }
}

function files(dir) {
	if (!existsSync(dir)) return []
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((p) => p.isFile() && !p.name.startsWith('.'))
		.map((p) => join(p.parentPath, p.name))
}

export { mergePlist } from './ios/modules.mjs'

const base =
	'uni-getAppAuthorizeSetting uni-getAppBaseInfo uni-getDeviceInfo uni-getSystemInfo uni-getSystemSetting uni-openAppAuthorizeSetting uni-prompt uni-rpx2px uni-storage uni-theme uni-getElementById uni-crash uni-privacy uni-dialogPage uni-event uni-exit uni-actionSheet uni-modal uni-form uni-convert2AbsFullPath uni-uasm uni-secure-network'.split(
		' '
	)
const builtIn = new Set(
	'uni-image uni-text uni-view uni-scroll-view uni-list-view uni-waterflow uni-swiper uni-movable uni-page-container uni-navigator uni-match-media uni-progress uni-picker uni-rich-text uni-rich-text-native uni-getAccessibilityInfo'.split(
		' '
	)
)
const dependencies = {
	'uni-verify': ['uni-network'],
	'uni-previewImage': ['uni-media'],
	'uni-phoneContact': ['uni-media'],
	'uni-share-weixin': ['uni-network'],
	'uni-chooseMedia': ['uni-media'],
	'uni-camera': ['uni-media'],
	'uni-barcode-scanning': ['uni-camera'],
	'uni-scanCode': ['uni-barcode-scanning'],
	'uni-showLoading': ['uni-loading'],
	'uni-editor': ['uni-web-view'],
	'uni-cloud-client': ['uni-websocket', 'uni-network', 'uni-media'],
	'uni-chooseLocation': ['uni-map-tencent', 'uni-location'],
	'uni-getBackgroundAudioManager': ['uni-network'],
	'uni-video': ['uni-screenBrightness'],
	'uni-canvas': ['uni-canvas-dom2'],
	'uni-install-wgt': ['uni-fileSystemManager', 'uni-zstd-decompress']
}

const iosProviders = {
	'uni-location-system': ['LocationSystemUniLocationSystem'],
	'uni-location-tencent': ['LocationTencentUniLocationTencent'],
	'uni-location-amap': ['LocationAmapUniLocationAmap'],
	'uni-oauth-weixin': ['OauthWeixinUniOAuthWeixin', 'OauthWeixinWxlogin'],
	'uni-oauth-apple': ['OauthAppleUniOAuthApple'],
	'uni-payment-wxpay': ['PaymentWxpayUniPaymentWxpay', 'PaymentWxpayWxpay'],
	'uni-payment-alipay': ['PaymentAlipayUniPaymentAlipay', 'PaymentAlipayAlipay'],
	'uni-share-weixin': ['ShareWeixinUniShareWeixin', 'ShareWeixinWxShare']
}
const serviceModules = new Set(['uni-location', 'uni-payment', 'uni-share', 'uni-oauth'])
const aliases = {
	'uni-facialRecognitionVerify': 'uni-facialVerify',
	'uni-getLocation': 'uni-location',
	'uni-createWebviewContext': 'uni-web-view',
	'uni-map': 'uni-map-tencent',
	'uni-ad': 'uni-ad-dom2'
}

export function resolveIosModules(modules = {}, info = {}, entitlements = {}, appid = '') {
	const selected = new Set(base)
	const configs = {}
	for (const [name, data] of Object.entries(modules)) {
		if (builtIn.has(name)) continue
		if (
			[
				'uni-createIntersectionObserver',
				'uni-createRequestPermissionListener',
				'uni-installApk',
				'uni-requestSystemPermission',
				'uni-weixin-common'
			].includes(name)
		)
			throw new Error(name + ' 是 Android 模块，请检查 app-ios.distribute.modules')
		const key = aliases[name] ?? name
		if (name === 'uni-map' && Object.keys(data).some((k) => k !== 'tencent'))
			throw new Error('Vapor iOS uni-map 仅适配腾讯地图')
		if (Object.hasOwn(iosProviders, key)) {
			const group = key.slice(0, key.lastIndexOf('-'))
			selected.add(group)
			configs[key] = data
		} else {
			selected.add(key)
			if (serviceModules.has(key)) {
				for (const [provider, cfg] of Object.entries(data)) {
					const id = key + '-' + provider
					if (!Object.hasOwn(iosProviders, id))
						throw new Error('Vapor iOS 未适配服务 ' + id)
					configs[id] = cfg
				}
			}
		}
	}
	const providers = []
	const hooksClasses = ['UTSSDKModulesDCloudUniCrashCrashManagerHookProxy']
	for (const name of selected) {
		if (serviceModules.has(name)) {
			const entries = Object.keys(configs).filter((key) => key.startsWith(name + '-'))
			if (!entries.length && name === 'uni-location') entries.push('uni-location-system')
			if (!entries.length) throw new Error(name + ' 缺少服务提供商配置')
			for (const id of entries) selected.add(id)
		} else if (Object.hasOwn(iosProviders, name)) {
			const [, service, provider] = name.split('-')
			const [type, hook] = iosProviders[name]
			const prefix = 'UTSSDKModulesDCloudUni'
			providers.push({ name: provider, service, class: prefix + type + 'ProviderImpl' })
			if (hook) hooksClasses.push(prefix + hook + 'HookProxy')
		} else if (
			/^uni-(?:payment|oauth|share-|push|ad(?:-|$)|verify|facial|map-|location-)/.test(
				name
			) &&
			![
				'uni-map-tencent',
				'uni-ad-dom2',
				'uni-verify',
				'uni-facialVerify',
				'uni-push'
			].includes(name)
		)
			throw new Error('iOS 尚未适配需要账号或专用原生配置的模块 ' + name)
		for (const dep of dependencies[name] ?? []) selected.add(dep)
	}
	const components = [
		{ delegateClass: 'UniInputElementRegister' },
		{ delegateClass: 'UniTextareaElementRegister' }
	]
	for (const [name, type] of Object.entries({
		'uni-map-tencent': 'Map',
		'uni-camera': 'Camera',
		'uni-canvas-dom2': 'Canvas',
		'uni-loading': 'Loading',
		'uni-video': 'Video',
		'uni-web-view': 'WebView',
		'uni-live-player': 'LivePlayer',
		'uni-live-pusher': 'LivePusher'
	}))
		if (selected.has(name)) components.push({ delegateClass: 'Uni' + type + 'ElementRegister' })
	if (selected.has('uni-barcode-scanning'))
		hooksClasses.push('UTSSDKModulesDCloudUniBarcodeScanningAppHookProxy')
	if (selected.has('uni-verify')) {
		const id = modules['uni-verify'].appid || info.geyan?.appid
		if (typeof id !== 'string' || !id.trim())
			throw new Error('iOS 一键登录缺少 uni-verify.appid 或 Info.plist 的 geyan.appid')
		mergePlist(info, { geyan: { appid: id.trim() } })
	}
	if (selected.has('uni-facialVerify'))
		info.NSCameraUsageDescription ??= '用于实人认证时拍摄人脸。'
	if (selected.has('uni-push')) {
		const push = modules['uni-push']
		for (const key of Object.keys(push))
			if (!['appid', 'appKey', 'appSecret', 'appkey', 'appsecret'].includes(key))
				throw new Error('iOS 推送不支持 uni-push.' + key + '，厂商通道请放在 app-android')
		const getui = {}
		for (const key of ['appid', 'appKey', 'appSecret']) {
			const value = push[key] || push[key.toLowerCase()] || info.getui?.[key]
			if (typeof value !== 'string' || !value.trim())
				throw new Error('iOS 推送缺少 uni-push.' + key + ' 或 Info.plist 的 getui.' + key)
			getui[key] = value.trim()
		}
		mergePlist(info, { getui, UIBackgroundModes: ['remote-notification'] })
		info.NSUserNotificationsUsageDescription ??= '用于接收消息通知。'
		hooksClasses.push('UTSSDKModulesDCloudUniPushHookProxy')
	}
	if (selected.has('uni-requestMerchantTransfer')) {
		hooksClasses.push('UTSSDKModulesDCloudUniRequestMerchantTransferWxpayManagerHookProxy')
		configs['uni-requestMerchantTransfer'] = modules['uni-requestMerchantTransfer']
	}
	if (selected.has('uni-map-tencent') || selected.has('uni-location-tencent')) {
		const keys = new Set(
			[
				modules['uni-map']?.tencent?.key,
				modules['uni-map-tencent']?.key,
				configs['uni-location-tencent']?.key,
				info.TencentLBSAPIKey
			]
				.map((value) => value?.trim())
				.filter(Boolean)
		)
		if (keys.size > 1) throw new Error('腾讯地图和定位共用 TencentLBSAPIKey，请配置一致的 key')
		const [key] = keys
		if (!key) throw new Error('腾讯地图或定位缺少 tencent.key 或 TencentLBSAPIKey')
		info.TencentLBSAPIKey = key
	}
	if (selected.has('uni-location-amap')) {
		const key = configs['uni-location-amap'].key?.trim() || info.AMapAPIKey?.trim()
		if (!key) throw new Error('高德定位缺少 amap.key 或 AMapAPIKey')
		info.AMapAPIKey = key
	}
	for (const [id, cfg] of Object.entries(configs)) {
		if (id.startsWith('uni-location-')) continue
		if (id === 'uni-oauth-apple') {
			mergePlist(entitlements, { 'com.apple.developer.applesignin': ['Default'] })
			continue
		}
		const alipay = id === 'uni-payment-alipay'
		const name = alipay ? 'alipay' : 'weixin'
		const existing = info.CFBundleURLTypes?.find(
			(item) => item.CFBundleURLName?.toLowerCase() === name
		)
		const current = existing?.CFBundleURLSchemes?.[0]
		const universalLink =
			cfg.universalLink?.trim() || (alipay ? info.Alipay : info.WeChat)?.universalLink?.trim()
		let scheme
		if (alipay) {
			scheme =
				cfg.scheme?.trim() ||
				current ||
				'alix' + (cfg.appid || appid).replace(/[^a-zA-Z0-9.-]/g, '')
			if (universalLink) mergePlist(info, { Alipay: { universalLink } })
		} else {
			scheme = cfg.appid?.trim() || info.WeChat?.appid?.trim()
			if (!scheme || !universalLink) throw new Error(id + ' 需要微信 appid 和 universalLink')
			if (
				(info.WeChat?.appid && info.WeChat.appid !== scheme) ||
				(info.WeChat?.universalLink && info.WeChat.universalLink !== universalLink)
			)
				throw new Error('微信登录、支付和分享的 appid 和 universalLink 必须一致')
			mergePlist(info, { WeChat: { appid: scheme, universalLink } })
		}
		if (!/^[a-z][a-z0-9.+-]*$/i.test(scheme) || (existing && current !== scheme))
			throw new Error(id + ' 回调 Scheme 无效或与 Info.plist 不一致')
		if (!existing)
			mergePlist(info, {
				CFBundleURLTypes: [{ CFBundleURLName: name, CFBundleURLSchemes: [scheme] }]
			})
		mergePlist(info, {
			LSApplicationQueriesSchemes: alipay
				? ['alipay', 'alipays', 'safepay']
				: ['weixin', 'weixinULAPI', 'weixinURLParamsAPI']
		})
		if (universalLink) {
			const url = URL.parse(universalLink)
			if (url?.protocol !== 'https:')
				throw new Error(id + ' universalLink 需要有效的 HTTPS 链接')
			mergePlist(entitlements, {
				'com.apple.developer.associated-domains': ['applinks:' + url.hostname]
			})
		}
	}
	for (const name of ['uni-canvas', 'uni-editor', 'uni-cloud-client']) selected.delete(name)
	return {
		selected,
		associatedDomains: !!entitlements['com.apple.developer.associated-domains']?.length,
		registry: { providers, hooksClasses, components }
	}
}

export function vaporIosPlan(project, source, exported = {}, info = {}, entitlements = {}) {
	const distribute = mergePlist(
		mergePlist({}, source['app-ios']?.distribute ?? {}),
		exported['app-ios']?.distribute ?? {}
	)
	mergePlist(info, distribute.privacyDescription ?? {})
	mergePlist(info, distribute.capabilities?.plists ?? {})
	mergePlist(entitlements, distribute.capabilities?.entitlements ?? {})
	for (const folder of [project, join(project, 'nativeResources/ios')]) {
		mergePlist(info, readPlist(join(folder, 'Info.plist')))
		mergePlist(entitlements, readPlist(join(folder, 'UTS.entitlements')))
	}
	const ad = vaporAd(source, 'ios', exported, info['uniapp-x']?.unionid)
	if (ad) {
		info['uniapp-x'] ??= {}
		info['uniapp-x'].unionid = ad.unionid
	}
	const modules = { ...distribute.modules }
	delete modules['uni-ad']
	delete modules['uni-ad-dom2']
	if (ad) modules['uni-ad-dom2'] = {}
	const plan = resolveIosModules(modules, info, entitlements, exported.id ?? source.appid)
	const { selected } = plan
	const captureMedia = ['uni-media', 'uni-recorder', 'uni-live-pusher', 'uni-live-player'].some(
		(name) => selected.has(name)
	)
	if (captureMedia) {
		info.NSCameraUsageDescription ??= '用于拍摄照片或视频。'
		info.NSMicrophoneUsageDescription ??= '用于录制音频。'
	}
	if (selected.has('uni-media')) {
		info.NSPhotoLibraryUsageDescription ??= '用于从相册选择照片或视频。'
		info.NSPhotoLibraryAddUsageDescription ??= '用于将照片或视频保存到相册。'
	}
	if (selected.has('uni-phoneContact'))
		info.NSContactsUsageDescription ??= '用于选择或保存联系人。'
	if (selected.has('uni-bluetooth'))
		info.NSBluetoothAlwaysUsageDescription ??= '用于发现和连接蓝牙设备。'
	if (selected.has('uni-oauth-apple') || selected.has('uni-authentication'))
		info.NSFaceIDUsageDescription ??= '用于验证用户身份。'
	if (selected.has('uni-accelerometer') || selected.has('uni-gyroscope'))
		info.NSMotionUsageDescription ??= '用于获取设备的运动数据。'
	if (selected.has('uni-calendar')) {
		info.NSCalendarsUsageDescription ??= '用于访问日历。'
		info.NSCalendarsFullAccessUsageDescription ??= '用于读取和修改日历事件。'
		info.NSCalendarsWriteOnlyAccessUsageDescription ??= '用于添加日历事件。'
	}
	if (selected.has('uni-getBackgroundAudioManager'))
		mergePlist(info, { UIBackgroundModes: ['audio'] })
	if (selected.has('uni-compass') && !selected.has('uni-location'))
		info.NSLocationWhenInUseUsageDescription ??= '用于获取指南针方向。'
	if (selected.has('uni-location') && !info.NSLocationWhenInUseUsageDescription?.trim())
		throw new Error(
			'iOS 定位请在 Info.plist 或 privacyDescription 填写 NSLocationWhenInUseUsageDescription'
		)
	return { ...plan, ad, captureMedia }
}

export function prepareIos(
	project,
	resources,
	manifest,
	sdk,
	dir,
	debugBase = false,
	source = {},
	sign = {}
) {
	mkdirSync(dir, { recursive: true })
	const info = {
		'CFBundleDisplayName': manifest.name,
		'CFBundleShortVersionString': manifest.version.name,
		'CFBundleVersion': String(manifest.version.code),
		'UILaunchScreen': {},
		'NSAppTransportSecurity': { NSAllowsArbitraryLoads: true },
		'UISupportedInterfaceOrientations': ['UIInterfaceOrientationPortrait'],
		'UIApplicationSceneManifest': {
			UIApplicationSupportsMultipleScenes: false,
			UISceneConfigurations: {
				UIWindowSceneSessionRoleApplication: [
					{
						UISceneConfigurationName: 'Default Configuration',
						UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate'
					}
				]
			}
		},
		'uniapp-x': {
			appid: manifest.id,
			channel: 'appstore',
			initPrivacyAuthorization: true
		}
	}
	const appResources = []
	const entitlements = {}
	const privacy = {}
	const loadPlist = (path, target) => mergePlist(target, readPlist(path))
	const config = (path) => (existsSync(path) ? parse(readFileSync(path, 'utf8')) : {})
	const sourceDir = join(sdk, 'ExtApiSrc')
	const frameworkInfo = /\.(xcframework|framework)[\\/]Info\.plist$/
	const libraryPaths = files(join(sdk, 'libs'))
		.filter((p) => frameworkInfo.test(p))
		.map(dirname)
	const libraries = new Set([
		'DCloudUTSFoundation',
		'DCloudUniappRuntime',
		'SDWebImage',
		'KSCrash',
		'DCloudUniExtComponent'
	])
	if (debugBase) libraries.add('DCloudDebugServe')
	const nativeLibraries = new Set()
	const pods = {}
	const podSources = new Set()
	const native = join(project, 'nativeResources/ios')
	const overlays = [project, native]
	const pluginRoot = join(dirname(resources), 'uni_modules')
	const plugins = []
	for (const entry of existsSync(pluginRoot)
		? readdirSync(pluginRoot, { withFileTypes: true })
		: []) {
		if (!entry.isDirectory()) continue
		const folder = join(pluginRoot, entry.name, 'utssdk/app-ios')
		if (!existsSync(folder)) continue
		const data = config(join(folder, 'config.json'))
		const name =
			'unimodule' +
			entry.name
				.split('-')
				.map((s) => s[0].toUpperCase() + s.slice(1))
				.join('')
		if (!/^[a-zA-Z]\w+$/.test(name)) throw new Error('无效的 iOS 插件名 ' + entry.name)
		const { pods: deps, sources } = podDependencies(data, entry.name)
		if (Object.keys(deps).length) pods[name] = deps
		for (const source of sources) podSources.add(source)
		const pluginSources = files(join(folder, 'src')).filter((p) =>
			/\.(swift|m|mm|c|cpp)$/.test(p)
		)
		if (!pluginSources.length) throw new Error(entry.name + ' 没有导出 iOS 原生源码')
		plugins.push({ name, id: entry.name, folder, data, sources: pluginSources })
		overlays.push(folder)
		mergePlist(info, data.plists ?? {})
		loadPlist(join(folder, 'Info.plist'), info)
		loadPlist(join(folder, 'UTS.entitlements'), entitlements)
		for (const framework of data.frameworks ?? []) {
			if (!/^[\w.]+$/.test(framework))
				throw new Error(entry.name + ' 无效的 iOS 系统库 ' + framework)
			nativeLibraries.add(
				framework.endsWith('.tbd')
					? 'usr/lib/' + framework
					: 'System/Library/Frameworks/' +
							framework.replace(/\.framework$/, '') +
							'.framework'
			)
		}
		for (const path of [...files(join(folder, 'Frameworks')), ...files(join(folder, 'Libs'))]) {
			if (frameworkInfo.test(path)) {
				libraryPaths.push(dirname(path))
				libraries.add(basename(dirname(path)).replace(/\.(xcframework|framework)$/, ''))
			}
			if (path.endsWith('.a')) nativeLibraries.add(path)
		}
		if (Number(data.deploymentTarget ?? 15) > 15)
			console.log(entry.name + ' 最低 iOS ' + data.deploymentTarget)
	}
	for (const folder of overlays) {
		mergePrivacy(privacy, readPlist(join(folder, 'PrivacyInfo.xcprivacy')))
		const res = join(folder, 'Resources')
		if (existsSync(res))
			for (const name of readdirSync(res))
				if (name === 'PrivacyInfo.xcprivacy')
					mergePrivacy(privacy, readPlist(join(res, name)))
				else if (!name.startsWith('.')) appResources.push(join(res, name))
	}
	const { selected, registry, ad, captureMedia } = vaporIosPlan(
		project,
		source,
		manifest,
		info,
		entitlements
	)
	if (selected.has('uni-push') && !sign.aps)
		throw new Error('iOS 推送需要带 Push Notifications 能力的描述文件（aps-environment）')
	if (selected.has('uni-location-amap')) {
		// 5.42 只附带高德定位的 Swift 适配层，两个原生库由项目提供。
		for (const name of ['AMapLocationKit', 'AMapFoundationKit']) {
			const path = join(native, 'Frameworks', name + '.xcframework')
			if (existsSync(join(path, 'Info.plist'))) libraryPaths.push(path)
			libraries.add(name)
		}
	}
	if (ad) {
		libraries.add('DCUniAdFoundation')
		appResources.push(join(sdk, 'Resources/DCUniAdSDK.bundle'))
	}
	if (selected.has('uni-map-tencent')) {
		appResources.push(join(sdk, 'Resources/uni-map-tencent.bundle'))
		pods.DCloudUTSExtAPI = {
			'Tencent-MapSDK': ['5.7.0'],
			'Tencent-MapVisualPlugin': ['3.1.0'],
			'Tencent-MapFoundation': ['>= 3.3.0'],
			'Tencent-MapUtils': ['1.2.3']
		}
	}
	if (selected.has('uni-barcode-scanning')) {
		pods.DCloudUTSExtAPI ??= {}
		pods.DCloudUTSExtAPI['GoogleMLKit/BarcodeScanning'] = ['~> 6.0.0']
	}
	const extLibraries = []
	const systemFrameworks = new Set()
	if (selected.has('uni-push') || selected.has('uni-verify')) {
		const deps = (pods.DCloudUTSExtAPI ??= {})
		deps.GTCommonSDK = ['3.2.7.0-noidfa']
		if (selected.has('uni-verify')) {
			deps.GYSDK = ['3.1.6.0']
			for (const name of ['WebKit', 'CoreFoundation', 'Network']) systemFrameworks.add(name)
			appResources.push(join(sdk, 'Resources/TYRZResource.bundle'))
		}
		if (selected.has('uni-push')) {
			entitlements['aps-environment'] = sign.aps
			Object.assign(entitlements, sign.pushCapabilities)
			deps.GTSDK = ['3.1.2.0']
			systemFrameworks.add('MobileCoreServices')
			systemFrameworks.add('UserNotifications')
			libraries.add('DCloudPermissionPush')
		}
	}
	const facialLibraries = []
	if (selected.has('uni-facialVerify')) {
		facialLibraries.push(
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
		)
		for (const name of facialLibraries) libraries.add(name)
		extLibraries.push('usr/lib/libresolv.tbd', 'usr/lib/libc++abi.tbd')
		for (const name of [
			'CoreGraphics',
			'Accelerate',
			'SystemConfiguration',
			'AssetsLibrary',
			'CoreTelephony',
			'QuartzCore',
			'CoreFoundation',
			'CoreLocation',
			'ImageIO',
			'CoreMedia',
			'CoreMotion',
			'AVFoundation',
			'WebKit',
			'AudioToolbox',
			'CFNetwork',
			'MobileCoreServices',
			'AdSupport'
		])
			systemFrameworks.add(name)
		libraries.add('DCloudPermissionCamera')
		for (const name of [
			'APBToygerFacade',
			'APBToygerFacadeSuitable',
			'BioAuthEngine',
			'ToygerService'
		])
			appResources.push(join(sdk, 'Resources', name + '.bundle'))
	}
	const allSources = files(sourceDir).filter((p) => p.endsWith('.swift'))
	const sources = []
	for (const name of selected) {
		const matches = allSources.filter((p) =>
			serviceModules.has(name)
				? basename(p) === name + '-index.swift'
				: basename(p).startsWith(name + '-')
		)
		if (!matches.length) throw new Error('iOS SDK 中未找到模块源码 ' + name)
		sources.push(...matches)
	}
	const wechat =
		selected.has('uni-requestMerchantTransfer') ||
		registry.providers.some((p) => ['weixin', 'wxpay'].includes(p.name))
	if (selected.has('uni-location') || selected.has('uni-map-tencent'))
		libraries.add('DCloudPermissionLocation')
	// Zstd 通过 dlopen 加载，无法从 Swift import 中推断。
	if (selected.has('uni-zstd-decompress')) libraries.add('UasmUniZstdDecompress')
	if (selected.has('uni-bluetooth')) libraries.add('DCloudPermissionBluetooth')
	if (wechat) {
		const wx = join(sdk, 'libs/WeChatSDK')
		if (!existsSync(join(wx, 'libWeChatSDK.a')) || !existsSync(join(wx, 'WXApi.h')))
			throw new Error('iOS SDK 缺少 WeChatSDK')
		extLibraries.push(join(wx, 'libWeChatSDK.a'))
		writeFileSync(
			join(dir, 'module.modulemap'),
			'module PackXWeChat { header ' + JSON.stringify(join(wx, 'WXApi.h')) + ' export * }'
		)
		writeFileSync(join(dir, 'WeChat.swift'), '@_exported import PackXWeChat\n')
		sources.push(join(dir, 'WeChat.swift'))
	}
	// 库使用的 import 决定额外链接库；系统 framework 由 Swift 自动链接。
	for (const path of [...sources, ...plugins.flatMap((p) => p.sources)]) {
		for (const match of readFileSync(path, 'utf8').matchAll(/\bimport\s+([\w]+)/g)) {
			if (
				libraryPaths.some(
					(p) => basename(p).replace(/\.(xcframework|framework)$/, '') === match[1]
				)
			)
				libraries.add(match[1])
		}
	}
	if (selected.has('uni-media')) libraries.add('DCloudPermissionAlbum')
	if (captureMedia) {
		libraries.add('DCloudPermissionCamera')
		libraries.add('DCloudPermissionMicrophone')
	}
	const linked = []
	const embed = []
	for (const name of libraries) {
		let path =
			libraryPaths.find((p) => basename(p) === name + '.xcframework') ||
			libraryPaths.find((p) => basename(p) === name + '.framework')
		if (!path) throw new Error('缺少 iOS 依赖库 ' + name)
		if (path.endsWith('.xcframework')) {
			const data = plist.parse(readFileSync(join(path, 'Info.plist'), 'utf8'))
			const slice = data.AvailableLibraries.find(
				(l) =>
					l.SupportedPlatform === 'ios' &&
					!l.SupportedPlatformVariant &&
					l.SupportedArchitectures.includes('arm64')
			)
			if (!slice) throw new Error(name + ' 缺少 iOS arm64 真机架构')
			path = join(path, slice.LibraryIdentifier, slice.LibraryPath)
		}
		if (name === 'AlipaySDK') appResources.push(join(path, 'AlipaySDK.bundle'))
		// 静态服务库只链接到实现它们的 ExtAPI，避免在主应用或其他插件重复加载同名类。
		if (
			facialLibraries.includes(name) ||
			['AlipaySDK', 'TencentLBS', 'DCloudPermissionLocation'].includes(name)
		)
			extLibraries.push(path)
		else linked.push(path)
		if (
			path.endsWith('.framework') &&
			run('file', ['-b', join(path, basename(path, '.framework'))], capture).includes(
				'dynamically linked shared library'
			)
		) {
			embed.push(path)
			const deps = run('otool', ['-L', join(path, basename(path, '.framework'))], capture)
			for (const match of deps.matchAll(/@rpath\/([\w]+)\.framework/g))
				if (match[1] !== name) libraries.add(match[1])
		} else if (existsSync(join(path, 'PrivacyInfo.xcprivacy'))) {
			// Xcode copies the resources and strips the static executable when embedding.
			embed.push(path)
		}
	}
	for (const path of nativeLibraries) linked.push(path)
	appResources.push(join(sdk, 'Resources/uni-prompt.bundle'))
	if (selected.has('uni-media'))
		appResources.push(
			...['DCMediaEditingController.bundle', 'DCTZImagePickerController.bundle'].map((p) =>
				join(sdk, 'Resources', p)
			)
		)
	const sdkApps = join(dir, 'uni-app-x/apps')
	rmSync(join(dir, 'uni-app-x'), { recursive: true, force: true })
	cpSync(resources, join(sdkApps, manifest.id), { recursive: true })
	writeFileSync(
		join(sdkApps, manifest.id, 'www/manifest.json'),
		vaporRuntimeManifest(manifest, ad)
	)
	appResources.push(join(dir, 'uni-app-x'))
	if (Object.keys(privacy).length) {
		writeFileSync(join(dir, 'PrivacyInfo.xcprivacy'), plist.build(privacy))
		appResources.push(join(dir, 'PrivacyInfo.xcprivacy'))
	}
	// 身份和版本以本次配置为准，不能被项目的旧 Info.plist 覆盖。
	Object.assign(info, {
		CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
		CFBundleExecutable: '$(EXECUTABLE_NAME)',
		CFBundleName: '$(PRODUCT_NAME)',
		CFBundlePackageType: 'APPL',
		CFBundleVersion: String(manifest.version.code),
		CFBundleShortVersionString: manifest.version.name
	})
	info['uniapp-x'].appid = manifest.id
	info['uniapp-x'].ipatype = debugBase ? 1 : 2
	if (debugBase) info.UIFileSharingEnabled = true
	info['uniapp-x'].uniRuntimeVersion = manifest['uni-app-x'].compilerVersion
	writeFileSync(join(dir, 'Info.plist'), plist.build(info))
	writeFileSync(join(dir, 'App.entitlements'), plist.build(entitlements))
	const targets = []
	const searchPaths = [...linked, ...extLibraries]
	const commonSettings = {
		...(wechat ? { SWIFT_INCLUDE_PATHS: ['$(inherited)', dir] } : {}),
		LIBRARY_SEARCH_PATHS: [
			'$(inherited)',
			...new Set(searchPaths.filter((p) => p.endsWith('.a')).map(dirname))
		],
		FRAMEWORK_SEARCH_PATHS: [
			'$(inherited)',
			'$(BUILT_PRODUCTS_DIR)',
			...new Set(searchPaths.filter((p) => p.endsWith('.framework')).map(dirname))
		],
		HEADER_SEARCH_PATHS: [
			'$(inherited)',
			join(sdk, 'Headers'),
			...new Set(files(join(sdk, 'Headers')).map(dirname))
		]
	}
	for (const name of systemFrameworks)
		extLibraries.push('System/Library/Frameworks/' + name + '.framework')
	for (const plugin of [{ name: 'DCloudUTSExtAPI', sources, data: registry }, ...plugins]) {
		const folder = join(dir, plugin.name)
		mkdirSync(folder, { recursive: true })
		const token =
			plugin.name === 'DCloudUTSExtAPI' ? plugin.name : plugin.name.slice('unimodule'.length)
		for (const name of ['UTSOC.h', 'UTSOC.mm'])
			writeFileSync(
				join(folder, name),
				readFileSync(join(sourceDir, name), 'utf8')
					.replaceAll('DCloudUTSExtAPI', token)
					.replaceAll('DCloudUTSConfig', 'PackXConfig' + token)
			)
		const data =
			plugin.name === 'DCloudUTSExtAPI'
				? registry
				: {
						hooksClasses: [plugin.data.hooksClass ?? []].flat(),
						components: plugin.data.components ?? [],
						providers: plugin.data.provider ? [plugin.data.provider].flat() : []
					}
		writeFileSync(join(folder, 'uts-config.json'), JSON.stringify(data))
		const text = plugin.sources.map((p) => readFileSync(p, 'utf8')).join('\n')
		const depends =
			plugin.name === 'DCloudUTSExtAPI'
				? []
				: [
						'DCloudUTSExtAPI',
						...plugins
							.filter(
								(p) =>
									p !== plugin &&
									new RegExp('\\bimport\\s+' + p.name + '\\b').test(text)
							)
							.map((p) => p.name)
					]
		targets.push({
			name: plugin.name,
			sources: [...plugin.sources, join(folder, 'UTSOC.mm')],
			resources: [
				join(folder, 'uts-config.json'),
				...(plugin.name === 'DCloudUTSExtAPI' &&
				existsSync(join(sourceDir, 'PrivacyInfo.xcprivacy'))
					? [join(sourceDir, 'PrivacyInfo.xcprivacy')]
					: [])
			],
			libraries: plugin.name === 'DCloudUTSExtAPI' ? [...linked, ...extLibraries] : linked,
			depends,
			settings: commonSettings
		})
	}
	targets.push({
		name: debugBase ? 'UniAppX' : 'PackX',
		sources: [join(import.meta.dirname, 'ios/AppDelegate.swift')],
		resources: appResources,
		libraries: linked,
		embed,
		depends: targets.map((p) => p.name),
		settings: {
			...commonSettings,
			GENERATE_INFOPLIST_FILE: 'NO',
			INFOPLIST_FILE: join(dir, 'Info.plist'),
			CODE_SIGN_ENTITLEMENTS: join(dir, 'App.entitlements')
		}
	})
	const deploymentTarget = String(
		Math.max(15, ...plugins.map((p) => Number(p.data.deploymentTarget ?? 15)))
	)
	const needsPods = Object.keys(pods).length > 0
	if (needsPods) {
		writeFileSync(
			join(dir, 'Podfile'),
			`${podfileConfig(dir, podSources, pods)}
platform :ios, '${deploymentTarget}'
target '${targets.at(-1).name}' do
end
packx[:targets].each do |name, dependencies|
  target name.to_s do
    dependencies.each { |lib, args| pod lib.to_s, *args }
  end
end
`
		)
	}
	return {
		targets,
		needsPods,
		deploymentTarget,
		modules: [...selected].map((name) => (name === 'uni-ad-dom2' ? 'uni-ad' : name)),
		plugins: plugins.map((p) => p.id)
	}
}

export function writeAppIcons(dir, { files, preview }) {
	mkdirSync(dir, { recursive: true })
	const images = iosIconSlots.map(([key, idiom, points, scale]) => {
		const size = points * scale
		const source = files[key] || preview
		const filename = key + '.png'
		const target = join(dir, filename)
		const png = files[key] && readFileSync(source)
		if (
			png &&
			png.toString('ascii', 1, 4) === 'PNG' &&
			png.readUInt32BE(16) === size &&
			png.readUInt32BE(20) === size
		)
			writeFileSync(target, png)
		else
			run('sips', [
				'-s',
				'format',
				'png',
				'-z',
				String(size),
				String(size),
				source,
				'--out',
				target
			])
		return { filename, idiom, size: points + 'x' + points, scale: scale + 'x' }
	})
	writeFileSync(
		join(dir, 'Contents.json'),
		JSON.stringify({ images, info: { author: 'xcode', version: 1 } })
	)
}

export async function readIosProfile(profile) {
	if (!profile || !statSync(profile, { throwIfNoEntry: false })?.isFile())
		throw new Error('请选择有效的 .mobileprovision 描述文件')
	try {
		const { stdout } = await exec('security', ['cms', '-D', '-i', resolve(profile)])
		return plist.parse(stdout)
	} catch {
		throw new Error('无法读取 iOS 描述文件，请重新选择 .mobileprovision 文件')
	}
}

export async function checkIosSigning({ profile, bundle, debugBase, push, associatedDomains }) {
	const data = await readIosProfile(profile)
	const environment = data.Entitlements?.['aps-environment']
	const aps = ['production', 'development'].includes(environment) ? environment : undefined
	if (push && !aps)
		throw new Error('UniPush 需要带 Push Notifications 能力的描述文件（aps-environment）')
	if (associatedDomains && !data.Entitlements?.['com.apple.developer.associated-domains'])
		throw new Error('通用链接需要带 Associated Domains 能力的描述文件')
	const sign = signingInfo(
		data,
		bundle,
		run('security', ['find-identity', '-v', '-p', 'codesigning'], capture),
		Date.now(),
		debugBase
	)
	const pushCapabilities = {}
	for (const name of [
		'com.apple.developer.networking.wifi-info',
		'com.apple.developer.usernotifications.time-sensitive'
	])
		if (data.Entitlements?.[name] === true) pushCapabilities[name] = true
	return { ...sign, aps, pushCapabilities }
}

export async function buildIos({
	source,
	sign,
	project,
	bundle,
	profile,
	icons,
	workspace,
	tool,
	debugBase = false
}) {
	const sdk = await ensureVaporSdk(join(workspace, '.local'), 'ios', tool.version)
	const { resources, manifest } = await exportApp(project, 'ios', source, tool)
	if (!/^\d+$/.test(String(manifest.version.code))) throw new Error('iOS versionCode 必须是整数')
	const dir = join(workspace, '.local/build', debugBase ? 'ios-base' : 'ios', bundle)
	const plan = prepareIos(project, resources, manifest, sdk, dir, debugBase, source, sign)
	process.send?.({ buildDir: dir })
	if (plan.needsPods && !plan.modules.includes('uni-map-tencent')) await checkXcode(true)
	const app = plan.targets.at(-1)
	Object.assign(app.settings, {
		PRODUCT_BUNDLE_IDENTIFIER: bundle,
		DEVELOPMENT_TEAM: sign.team,
		CODE_SIGN_STYLE: 'Manual',
		CODE_SIGN_IDENTITY: sign.identity,
		PROVISIONING_PROFILE_SPECIFIER: sign.uuid
	})
	if (icons?.preview) {
		const assets = join(dir, 'Assets.xcassets')
		writeAppIcons(join(assets, 'AppIcon.appiconset'), icons)
		app.resources.push(assets)
		app.settings.ASSETCATALOG_COMPILER_APPICON_NAME = 'AppIcon'
	}
	const xcode = writeProject(dir, plan.targets, plan.deploymentTarget)
	process.send?.({ step: 2 })
	console.log(
		'[2/3] Xcode 本地构建',
		bundle,
		sign.method,
		'iOS ' + plan.deploymentTarget,
		'插件',
		plan.plugins.join(', ') || '无'
	)
	const { ipa, binary } = archiveIos({
		dir,
		profile,
		bundle,
		sign,
		xcode,
		needsPods: plan.needsPods
	})
	const info = JSON.parse(
		run('plutil', ['-convert', 'json', '-o', '-', join(binary, 'Info.plist')], capture)
	)
	if (
		info.CFBundleIdentifier !== bundle ||
		String(info.CFBundleVersion) !== String(manifest.version.code) ||
		info.CFBundleShortVersionString !== manifest.version.name ||
		info['uniapp-x']?.appid !== manifest.id ||
		info['uniapp-x'].ipatype !== (debugBase ? 1 : 2) ||
		(debugBase && !info.UIFileSharingEnabled)
	)
		throw new Error('IPA 的标识、版本或打包类型校验失败')
	verifyVaporResources(join(binary, 'uni-app-x/apps', manifest.id, 'www'))
	return {
		ipa,
		binary,
		version: manifest.version,
		modules: plan.modules,
		plugins: plan.plugins,
		dir,
		domains: readPlist(join(dir, 'App.entitlements'))['com.apple.developer.associated-domains']
	}
}

export function archiveIos({ dir, profile, bundle, sign, xcode, hello, needsPods }) {
	const installed = join(homedir(), 'Library/MobileDevice/Provisioning Profiles')
	mkdirSync(installed, { recursive: true })
	copyFileSync(resolve(profile), join(installed, sign.uuid + '.mobileprovision'))
	const archivePath = join(dir, hello ? 'HBuilder-Hello.xcarchive' : 'PackX.xcarchive')
	const exportPath = join(dir, 'export')
	for (const path of [archivePath, exportPath]) rmSync(path, { recursive: true, force: true })
	const env = { ...process.env }
	delete env.ELECTRON_RUN_AS_NODE
	delete env.TAO_PACKX_APPKEY
	if (hello || needsPods) run('pod', ['install', '--no-repo-update'], { cwd: hello || dir, env })
	run(
		'xcodebuild',
		[
			...(hello
				? ['-workspace', join(hello, 'HBuilder-Hello.xcworkspace'), '-scheme', 'HBuilder']
				: needsPods
					? ['-workspace', join(dir, 'PackX.xcworkspace'), '-scheme', 'PackX-Archive']
					: ['-project', xcode, '-scheme', 'PackX-Archive']),
			'-sdk',
			'iphoneos',
			'-configuration',
			'Release',
			'-destination',
			'generic/platform=iOS',
			'-derivedDataPath',
			join(dir, 'DerivedData'),
			'-archivePath',
			archivePath,
			'archive'
		],
		{ env }
	)
	const options = join(dir, 'ExportOptions.plist')
	writeFileSync(
		options,
		plist.build({
			method: sign.method,
			destination: 'export',
			signingStyle: 'manual',
			teamID: sign.team,
			signingCertificate: sign.identity,
			provisioningProfiles: { [bundle]: sign.uuid }
		})
	)
	run(
		'xcodebuild',
		[
			'-exportArchive',
			'-archivePath',
			archivePath,
			'-exportPath',
			exportPath,
			'-exportOptionsPlist',
			options
		],
		{ env }
	)
	process.send?.({ step: 3 })
	console.log('[3/3] 校验 IPA 签名、Bundle ID、版本与发行资源')
	const ipa = files(exportPath).filter((p) => p.endsWith('.ipa'))
	if (ipa.length !== 1) throw new Error('未找到本次唯一的 IPA 产物')
	const unpacked = join(dir, 'verify')
	rmSync(unpacked, { recursive: true, force: true })
	return { ipa: ipa[0], binary: verifyIosArchive(ipa[0], unpacked) }
}

export function verifyIosArchive(ipa, unpacked) {
	run('ditto', ['-x', '-k', ipa, unpacked])
	const apps = readdirSync(join(unpacked, 'Payload')).filter((p) => p.endsWith('.app'))
	if (apps.length !== 1) throw new Error('IPA 主应用结构不正确')
	const binary = join(unpacked, 'Payload', apps[0])
	run('codesign', ['--verify', '--deep', '--strict', binary], capture)
	return binary
}
