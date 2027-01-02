import { uniPushConfig } from '../project.mjs'
import { writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
	addMavenRepository,
	applyPushChannels,
	androidSettings,
	applyAndroidRequirements,
	coordinate,
	readConfig
} from '../native.mjs'

const names = {
	Camera: 'io.dcloud.js.camera.CameraFeatureImpl',
	Barcode: 'io.dcloud.feature.barcode2.BarcodeFeatureImpl',
	VideoPlayer: 'io.dcloud.media.MediaFeatureImpl',
	OAuth: 'io.dcloud.feature.oauth.OAuthFeatureImpl',
	Share: 'io.dcloud.share.ShareFeatureImpl',
	Payment: 'io.dcloud.feature.payment.PaymentFeatureImpl'
}

export const androidModuleNames = new Set([
	...Object.keys(names),
	'Push',
	'Webview-x5',
	'FacialRecognitionVerify',
	'Geolocation',
	'Record',
	'UniNView'
])

export function androidModulePlan(project, plus, plugins, uts, packageName) {
	const settings = androidSettings(plus.distribute?.android)
	const maven = []
	const repositories = new Set()
	for (const { id, config } of [
		...plugins.filter((p) => p.bundle).map((p) => ({ id: p.id, config: p.bundle.config })),
		...uts.filter((p) => !p.issue).map((p) => ({ id: p.name, config: p.config }))
	]) {
		applyAndroidRequirements(settings, config, id)
		for (const repo of config.repositories ?? []) addMavenRepository(repositories, repo, id)
		for (const dep of config.dependencies ?? []) {
			// 仅解析公开仓库坐标和 exclude 声明，不执行插件提供的 Gradle 脚本。
			const block = dep?.source?.match(
				/^\s*(?:implementation|api)\s*\(\s*['"]([^'"]+)['"]\s*[,)]\s*\{([^{}]+)\}\s*\)?\s*;?\s*$/
			)
			if (!block) {
				maven.push(coordinate(dep, id))
				continue
			}
			const excludes = block[2]
				.trim()
				.split(/[;\n]+/)
				.filter((line) => line.trim())
				.map((line) => {
					const match = line
						.trim()
						.match(
							/^exclude\s+group\s*:\s*['"]([\w.-]+)['"](?:\s*,\s*module\s*:\s*['"]([\w.-]+)['"])?$/
						)
					if (!match) throw new Error(id + ' 不支持的 Maven exclude 声明')
					return { group: match[1], module: match[2] }
				})
			maven.push({ coordinate: coordinate(block[1], id), excludes })
		}
	}
	const placeholdersPath = join(project, 'nativeResources/android/manifestPlaceholders.json')
	const placeholders = readConfig(placeholdersPath)
	const configs = plus.distribute?.sdkConfigs ?? {}
	const standaloneFcm = !!(plus.modules?.Push && configs.push?.fcm)
	if (standaloneFcm && Object.keys(configs.push).length !== 1)
		throw new Error('独立 FCM 不能与 UniPush 或其他推送服务同时启用')
	const push =
		plus.modules?.Push &&
		!standaloneFcm &&
		uniPushConfig(plus, 'android', {
			appid:
				placeholders['plus.unipush.appid'] ||
				placeholders.PUSH_APPID ||
				placeholders.GETUI_APPID,
			appkey: placeholders['plus.unipush.appkey'] || placeholders.PUSH_APPKEY,
			appsecret: placeholders['plus.unipush.appsecret'] || placeholders.PUSH_APPSECRET
		})
	const providers = {
		'payment.alipay': ['AliPay', 'io.dcloud.feature.payment.alipay.AliPay'],
		'payment.weixin': ['Payment-Weixin', 'io.dcloud.feature.payment.weixin.WeiXinPay'],
		'share.weixin': ['Weixin', 'io.dcloud.share.mm.WeiXinApiManager'],
		'oauth.weixin': ['OAuth-Weixin', 'io.dcloud.feature.oauth.weixin.WeiXinOAuthService'],
		'oauth.univerify': ['OAuth-IGETui', 'io.dcloud.feature.igetui.GeTuiOAuthService']
	}
	const services = {}
	let wxid
	for (const name of Object.keys(plus.modules ?? {})) {
		const group = name.toLowerCase()
		if (!['geolocation', 'payment', 'oauth', 'share'].includes(group)) continue
		services[group] = []
		for (const [service, cfg] of Object.entries(configs[group] ?? {})) {
			if (cfg.__platform__ && !cfg.__platform__.includes('android')) continue
			if (group === 'geolocation') {
				if (service !== 'system')
					throw new Error('普通 uni-app Android 尚未适配定位服务 ' + service)
				continue
			}
			const entry = providers[group + '.' + service]
			if (!entry) throw new Error('普通 uni-app Android 未适配服务 ' + group + '.' + service)
			services[group].push([service, entry])
			if (service === 'univerify') {
				const id =
					cfg.appid || placeholders.GY_APP_ID || (!push && placeholders.GETUI_APPID)
				if (!id || !id.trim())
					throw new Error(
						[
							'一键登录缺少离线应用 ID（GY_APP_ID）。',
							'1. 登录 DCloud 开发者中心 https://dev.dcloud.net.cn/',
							'   在「一键登录 → 应用管理」复制当前应用的「一键登录应用ID（离线打包使用）」。',
							'2. 新建或打开以下文件，已有配置请保留。',
							placeholdersPath,
							'3. 将复制的 ID 填入空引号内，保存后重新打包。',
							'{ "GY_APP_ID": "" }'
						].join('\n')
					)
				Object.assign(placeholders, {
					GY_APP_ID: id,
					GETUI_APPID: id,
					GT_INSTALL_CHANNEL: 'HBuilder'
				})
			} else if (service === 'weixin') {
				const id = cfg.appid?.trim()
				if (!id || (wxid && wxid !== id))
					throw new Error('微信支付、分享与登录请填写一致的 appid')
				wxid = id
			}
		}
	}
	const plan = { settings, maven, repositories: [...repositories], placeholders, services, wxid }
	if (standaloneFcm) {
		plan.standaloneFcm = true
		applyPushChannels(project, { fcm: {} }, plan, packageName, true)
	}
	if (push) {
		placeholders.GETUI_APPID = push.appid
		for (const [key, value] of Object.entries(push)) placeholders['plus.unipush.' + key] = value
		const cfg = configs.push?.unipush ?? {}
		const channels = {}
		const aliases = { mi: 'xiaomi', huawei: 'hms', google: 'fcm' }
		const options = ['version', 'offline', 'icons', '__platform__']
		for (const [name, value] of Object.entries(cfg)) {
			if (!value || Object.hasOwn(push, name) || options.includes(name)) continue
			channels[aliases[name] ?? name] = value
		}
		for (const name of cfg.offline?.platform ?? []) channels[aliases[name] ?? name] ??= {}
		applyPushChannels(project, channels, plan, packageName, true)
		if (plan.fcm) placeholders.GETUI_APP_ID = push.appid
		plan.channels = Object.keys(channels)
	}
	return plan
}

// 普通 Android 离线 SDK 按功能选择库，不能把示例工程中的全部服务打入应用。
export function androidModules({
	sdk,
	dir,
	services,
	wxid,
	packageName,
	plus,
	properties,
	application,
	permissions,
	plan,
	uts
}) {
	const available = readdirSync(join(sdk, 'SDK/libs'))
	const libs = new Set()
	function include(prefix) {
		const matches = available.filter(
			(name) =>
				(name === prefix + '.aar' ||
					name.startsWith(prefix + '-') ||
					name.startsWith(prefix + '@') ||
					name.startsWith(prefix + '_')) &&
				name.endsWith('.aar')
		)
		if (matches.length !== 1)
			throw new Error('请检查普通离线 SDK/libs 中的 ' + prefix + '，应有唯一的对应 AAR')
		libs.add(join(sdk, 'SDK/libs', matches[0]))
	}
	for (const prefix of [
		'lib.5plus.base-release',
		'android-gif-drawable',
		'uniapp-v8-release',
		available.includes('msa_mdid_1.0.13.aar') ? 'msa_mdid_1.0.13' : 'oaid_sdk',
		'install-apk-release',
		'breakpad-build-release'
	])
		include(prefix)
	if (plan.debugBase) {
		include('debug-server-release')
		plan.maven.push('com.squareup.okhttp3:okhttp:3.12.12')
	}
	const modules = plus.modules ?? {}
	const features = properties.getElementsByTagName('features')[0]
	if (!features) throw new Error('SDK 的 dcloud_properties.xml 缺少 features')
	// 仅继承基础库的注册，服务商、扩展功能和启动服务由本次构建重新生成。
	const core = new Set(
		'Console Device File Proximity Storage Cache Invocation Navigator NativeUI UI Gallery Downloader Uploader Zip Audio Runtime XMLHttpRequest Accelerometer Orientation NativeObj Geolocation'.split(
			' '
		)
	)
	for (const item of [...features.getElementsByTagName('feature')]) {
		const name = item.getAttribute('name')
		if (!core.delete(name)) features.removeChild(item)
		else
			for (const child of [...item.getElementsByTagName('module')]) {
				if (name !== 'UI' || child.getAttribute('name') !== 'Navigator')
					item.removeChild(child)
			}
	}
	for (const service of [...properties.getElementsByTagName('service')])
		service.parentNode.removeChild(service)
	plan.featureClasses = []
	function register(parent, tag, name, value) {
		let item = [...parent.getElementsByTagName(tag)].find(
			(e) => e.getAttribute('name') === name
		)
		if (!item) {
			item = properties.createElement(tag)
			item.setAttribute('name', name)
			parent.appendChild(item)
		}
		item.setAttribute('value', value)
		plan.featureClasses.push(value)
		return item
	}
	const wxCallbacks = {}
	permissions(
		['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE'],
		'5+ 基础库'
	)
	for (const name of Object.keys(modules)) {
		const allow = (...items) =>
			permissions(
				items.map((p) => 'android.permission.' + p),
				name
			)
		if (name === 'Push') {
			include('aps-release')
			const impl = 'io.dcloud.feature.aps.APSFeatureImpl'
			const push = register(features, 'feature', 'Push', impl)
			allow('POST_NOTIFICATIONS')
			if (plan.standaloneFcm) {
				include('aps-fcm-release')
				register(push, 'module', 'fcm', 'io.dcloud.feature.fcm.FCMPushService')
				continue
			}
			if (plan.fcm) {
				include('aps-unipush-gp-release')
				include('aps-igexin-fcm-release')
			} else include('aps-unipush-release')
			register(push, 'module', 'unipush', 'io.dcloud.feature.unipush.GTPushService')
			let services = properties.getElementsByTagName('services')[0]
			if (!services)
				services = properties.documentElement.appendChild(
					properties.createElement('services')
				)
			register(services, 'service', 'push', impl)
			continue
		}
		if (name === 'Webview-x5') {
			include('webview-x5-release')
			include('weex_webview-x5-release')
			continue
		}
		if (name === 'FacialRecognitionVerify') {
			for (const lib of [
				'uni-facialVerify-release',
				'aliyun-base',
				'aliyun-facade',
				'aliyun-face',
				'aliyun-faceaudio',
				'aliyun-facelanguage',
				'aliyun-photinus',
				'aliyun-wishverify',
				'Android-AliyunFaceGuard',
				'APSecuritySDK-deepSec'
			])
				include(lib)
			plan.maven.push(
				'com.aliyun.dpa:oss-android-sdk:2.9.21',
				'com.squareup.okio:okio:1.14.0'
			)
			allow('CAMERA')
			continue
		}
		if (name === 'Geolocation') {
			allow('ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_WIFI_STATE')
			continue
		}
		if (name === 'Record') {
			register(features, 'feature', 'Audio', 'io.dcloud.feature.audio.AudioFeatureImpl')
			include('audio-mp3aac-release')
			allow('RECORD_AUDIO')
			continue
		}
		if (name === 'UniNView') continue
		const feature = register(features, 'feature', name, names[name])
		if (name === 'VideoPlayer') {
			include('media-release')
			include('weex_videoplayer-release')
		}
		if (name === 'Camera' || name === 'Barcode') allow('CAMERA')
		const group = name.toLowerCase()
		for (const [service, entry] of services[group] ?? []) {
			include(group + '-' + service + '-release')
			register(feature, 'module', ...entry)
			if (service === 'alipay') {
				plan.maven.push('com.alipay.sdk:alipaysdk-android:15.8.11')
				allow('ACCESS_WIFI_STATE')
			} else if (service === 'weixin') {
				// 分享和登录共用入口，启用微信登录时沿用 SDK 示例的登录基类。
				if (group === 'payment')
					wxCallbacks.WXPayEntryActivity =
						'io.dcloud.feature.payment.weixin.AbsWXPayCallbackActivity'
				else if (group === 'oauth')
					wxCallbacks.WXEntryActivity =
						'io.dcloud.feature.oauth.weixin.AbsWXCallbackActivity'
				else wxCallbacks.WXEntryActivity ??= 'io.dcloud.share.mm.AbsWXCallbackActivity'
				allow('MODIFY_AUDIO_SETTINGS')
			}
		}
	}
	if (wxid) {
		plan.maven.push('com.tencent.mm.opensdk:wechat-sdk-android-without-mta:6.8.0')
		application('meta-data', { name: 'WX_APPID', value: wxid })
		const wxapi = join(dir, 'java/wxapi')
		mkdirSync(wxapi, { recursive: true })
		for (const [name, base] of Object.entries(wxCallbacks)) {
			writeFileSync(
				join(wxapi, name + '.java'),
				`package ${packageName}.wxapi;\n\npublic class ${name} extends ${base} {}\n`
			)
			const pay = name === 'WXPayEntryActivity'
			if (pay)
				application('activity', {
					name: 'io.dcloud.feature.payment.weixin.WXPayProcessMeadiatorActivity',
					exported: 'false',
					excludeFromRecents: 'true',
					theme: '@style/ProjectDialogTheme'
				})
			const activity = application('activity', {
				name: packageName + '.wxapi.' + name,
				exported: 'true',
				launchMode: 'singleTop',
				theme: '@android:style/Theme.Translucent.NoTitleBar'
			})
			if (!pay) {
				const filter = application('intent-filter', {}, activity)
				application('action', { name: 'android.intent.action.VIEW' }, filter)
				application('category', { name: 'android.intent.category.DEFAULT' }, filter)
				application('data', { scheme: wxid }, filter)
			}
		}
	}
	if (uts.length || modules.FacialRecognitionVerify) {
		include('utsplugin-release')
		plan.maven.push(
			'com.squareup.okhttp3:okhttp:3.12.12',
			'androidx.core:core-ktx:1.6.0',
			'org.jetbrains.kotlin:kotlin-stdlib:2.2.0',
			'org.jetbrains.kotlin:kotlin-reflect:2.2.0',
			'org.jetbrains.kotlinx:kotlinx-coroutines-core:1.8.1',
			'org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1',
			'com.github.getActivity:XXPermissions:18.63'
		)
	}
	return [...libs]
}
