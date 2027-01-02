// Vapor Android SDK/libs 中的名称省略 -release.aar。
const base = [
	'app-common',
	'app-runtime',
	'breakpad-build',
	'uts-runtime',
	'ext-component',
	'uni-dialogPage',
	'uni-event',
	'uni-crash',
	'uni-getElementById',
	'uni-pullDownRefresh',
	'uni-storage',
	'uni-exit',
	'uni-theme',
	'uni-getAppBaseInfo',
	'uni-getDeviceInfo',
	'uni-getSystemInfo',
	'uni-getAccessibilityInfo',
	'uni-getAppAuthorizeSetting',
	'uni-getSystemSetting',
	'uni-openAppAuthorizeSetting',
	'uni-prompt',
	'uni-rpx2px',
	'uni-secure-network',
	'uni-uasm',
	'uni-convert2AbsFullPath'
]
const builtIn = new Set([
	'uni-page-container',
	'uni-swiper',
	'uni-waterflow',
	'uni-list-view',
	'uni-cloud-client',
	'uni-navigator',
	'uni-match-media',
	'uni-progress',
	'uni-picker'
])
const requires = {
	'uni-swiper': ['uni-createIntersectionObserver'],
	'uni-verify': ['uni-network'],
	'uni-facialVerify': ['facialRecognitionVerify-support'],
	'uni-previewImage': [
		'uni-media',
		'uni-network',
		'uni-fileSystemManager',
		'uni-modal',
		'uni-actionSheet'
	],
	'uni-media': ['nativeobj-preview', 'uni-actionSheet'],
	'uni-chooseMedia': ['uni-media', 'uni-modal', 'uni-actionSheet'],
	'uni-video': ['uni-fileSystemManager', 'uni-screenBrightness'],
	'uni-showLoading': ['uni-loading'],
	'uni-canvas-dom2': ['uni-canvas-component'],
	'uni-ad-dom2': ['uni-ad-splash', 'uniad-native'],
	'uni-camera': ['uni-media'],
	'uni-barcode-scanning': ['uni-camera'],
	'uni-scanCode': ['uni-barcode-scanning'],
	'uni-getBackgroundAudioManager': ['uni-network'],
	'uni-recorder': ['audio-mp3aac'],
	'uni-install-wgt': ['uni-fileSystemManager', 'uni-zstd-decompress'],
	'uni-openDocument': ['uni-fileSystemManager'],
	'uni-phoneContact': ['uni-media'],
	'uni-editor': ['uni-web-view'],
	'richtext': ['uni-arrayBufferToBase64', 'uni-web-view'],
	'uni-live-pusher': [
		'uni-fileSystemManager',
		'uni-network',
		'pldroid-media-streaming-3.1.6.jar'
	],
	'uni-chooseLocation': ['uni-location', 'uni-map-tencent'],
	'uni-openLocation': ['uni-actionSheet', 'uni-map-tencent'],
	'uni-network-cronet': ['uni-network'],
	'uni-network-cronet-gms': ['uni-network']
}
const wechat = 'com.tencent.mm.opensdk:wechat-sdk-android:6.8.0'
const audio = 'com.google.android.exoplayer:exoplayer-core:2.18.0'
const tencent = 'com.tencent.map.geolocation:TencentLocationSdk-openplatform:7.5.4.3'
const maven = {
	'uni-facialVerify': ['com.aliyun.dpa:oss-android-sdk:2.9.11'],
	'uni-media': [
		'pl.droidsonroids.gif:android-gif-drawable:1.2.33',
		'com.github.bumptech.glide:glide:4.16.0',
		'androidx.recyclerview:recyclerview:1.3.2'
	],
	'uni-fileSystemManager': ['org.brotli:dec:0.1.2'],
	'uni-video': [
		'androidx.media3:media3-exoplayer:1.8.0',
		'androidx.media3:media3-exoplayer-hls:1.8.0'
	],
	'uni-sse': ['com.squareup.okhttp3:okhttp-sse:3.12.12'],
	'uni-web-view': ['androidx.webkit:webkit:1.6.0'],
	'uni-camera': [
		'androidx.appcompat:appcompat:1.7.0',
		...['core', 'camera2', 'lifecycle', 'view'].map(
			(n) => 'androidx.camera:camera-' + n + ':1.4.1'
		)
	],
	'uni-barcode-scanning': [
		'com.google.mlkit:barcode-scanning:17.2.0',
		'com.github.albfernandez:juniversalchardet:2.0.4'
	],
	'uni-createInnerAudioContext': [audio],
	'uni-getBackgroundAudioManager': [audio, 'androidx.media:media:1.7.0'],
	'uni-live-player': ['com.qiniu:qplayer2-core:1.5.0'],
	'uni-live-pusher': ['android.arch.lifecycle:extensions:1.1.1', 'com.qiniu:happy-dns:1.0.0'],
	'uni-payment-alipay': ['com.alipay.sdk:alipaysdk-android:15.8.17'],
	'uni-payment-wxpay': [wechat],
	'uni-weixin-common': [wechat],
	'uni-requestMerchantTransfer': [wechat],
	'uni-location-tencent': [tencent],
	'uni-location-amap': ['com.amap.api:location:11.3.101'],
	'uni-map-tencent': [
		tencent,
		'com.tencent.map:tencent-map-vector-sdk:6.13.0.260731.bb0666d5.209828299',
		'com.tencent.openmap:foundation:0.9.1.6875646',
		'com.tencent.map:sdk-utilities:1.0.12',
		'com.github.bumptech.glide:glide:4.16.0'
	]
}
const providerClasses = {
	'location-system': 'LocationSystem.UniLocationSystemProviderImpl',
	'location-tencent': 'LocationTencent.UniLocationTencentProviderImpl',
	'location-amap': 'LocationAmap.UniLocationAmapProviderImpl',
	'payment-alipay': 'PaymentAlipay.UniPaymentAlipayProviderImpl',
	'payment-wxpay': 'PaymentWxpay.UniPaymentWxpayProviderImpl',
	'oauth-weixin': 'OauthWeixin.UniOAuthWeixinProviderImpl',
	'share-weixin': 'ShareWeixin.UniShareWeixinProviderImpl'
}

export function resolveModules(modules = {}, availableSdkFiles) {
	const libs = new Set(base)
	const hooks = ['uts.sdk.modules.DCloudUniCrash.CrashHook']
	const providers = []
	const placeholders = {}
	const aliases = {
		'uni-facialRecognitionVerify': 'uni-facialVerify',
		'uni-rich-text': 'richtext',
		'uni-rich-text-native': 'richtext',
		'uni-canvas': 'uni-canvas-dom2',
		'uni-createWebviewContext': 'uni-web-view',
		'uni-getLocation': 'uni-location',
		'uni-ad': 'uni-ad-dom2',
		'uni-map': 'uni-map-tencent'
	}
	for (const name of Object.keys(modules)) {
		if (builtIn.has(name)) {
			for (const dep of requires[name] ?? [])
				if (availableSdkFiles?.has(dep + '-release.aar')) libs.add(dep)
			continue
		}
		if (
			!/^uni-[\w-]+$/.test(name) ||
			name.startsWith('uni-push-') ||
			['uni-virtualPayment', 'uni-oauth-apple'].includes(name) ||
			(/^uni-ad(?:-|$)/.test(name) && !['uni-ad', 'uni-ad-dom2'].includes(name))
		)
			throw new Error('尚未适配 Android 模块 ' + name + '，请检查 manifest.json 的模块配置')
		libs.add(aliases[name] ?? name)
	}
	if (modules['uni-map'] && Object.keys(modules['uni-map']).some((key) => key !== 'tencent'))
		throw new Error('uni-map 仅适配腾讯地图')
	for (const lib of libs) {
		for (const dep of requires[lib] ?? []) libs.add(dep)
		if (['uni-location', 'uni-oauth', 'uni-share', 'uni-payment'].includes(lib)) {
			const service = lib.slice(4)
			const options =
				modules[lib] ?? (service === 'location' ? modules['uni-getLocation'] : null)
			const names = Object.keys(options ?? {})
			if (!names.length && service === 'location') names.push('system')
			if (!names.length) throw new Error(lib + ' 缺少服务提供商配置')
			for (const name of names) {
				const type = providerClasses[service + '-' + name]
				if (!type) throw new Error('尚未适配 ' + lib + ' 服务提供商 ' + name)
				libs.add(lib + '-' + name)
				providers.push({ name, service, class: 'uts.sdk.modules.DCloudUni' + type })
				if (name === 'weixin' || name === 'wxpay') {
					const id = options[name]?.appid?.trim()
					if (!id || (placeholders.WX_APPID && placeholders.WX_APPID !== id))
						throw new Error(lib + ' 请配置一致的微信 appid')
					placeholders.WX_APPID = id
					if (name === 'weixin') libs.add('uni-weixin-common')
				}
			}
		}
	}
	if (libs.has('uni-network-cronet') && libs.has('uni-network-cronet-gms'))
		throw new Error('Cronet 不能同时使用 GMS 和非 GMS 版本')
	for (const [lib, hook] of Object.entries({
		'uni-barcode-scanning': 'BarcodeScanning.AppHookProxy',
		'uni-shareWithSystem': 'ShareWithSystem.ShareWithSystemHook',
		'uni-openDocument': 'OpenDocument.UniOpenDocumentHookProxy'
	}))
		if (libs.has(lib)) hooks.push('uts.sdk.modules.DCloudUni' + hook)
	const metadata = {}
	if (libs.has('uni-location-amap')) {
		const key = modules['uni-location']?.amap?.key ?? modules['uni-getLocation']?.amap?.key
		if (!key?.trim()) throw new Error('高德定位缺少 amap.key')
		metadata['com.amap.api.v2.apikey'] = key.trim()
	}
	if (libs.has('uni-map-tencent') || libs.has('uni-location-tencent')) {
		const key =
			modules['uni-map']?.tencent?.key ||
			modules['uni-map-tencent']?.key ||
			modules['uni-location']?.tencent?.key ||
			modules['uni-getLocation']?.tencent?.key
		if (!key?.trim()) throw new Error('腾讯地图或定位缺少 tencent.key')
		metadata.TencentMapSDK = key
	}
	const sdkFiles = [...libs].map((n) => (n.endsWith('.jar') ? n : n + '-release.aar'))
	// 个验和阿里云的库名带版本号，按所选离线 SDK 取文件。
	if (availableSdkFiles) {
		const prefixes = []
		if (libs.has('uni-verify')) prefixes.push('GY-')
		if (libs.has('uni-facialVerify'))
			prefixes.push(
				'aliyun-base-',
				'aliyun-facade-',
				'aliyun-face-',
				'aliyun-faceaudio-',
				'aliyun-facelanguage-',
				'aliyun-wishverify-',
				'Android-AliyunFaceGuard-',
				'APSecuritySDK-'
			)
		for (const prefix of prefixes) {
			const matches = [...availableSdkFiles].filter(
				(file) => file.startsWith(prefix) && file.endsWith('.aar')
			)
			if (matches.length !== 1) throw new Error('离线 SDK 应恰好包含一个 ' + prefix + '*.aar')
			sdkFiles.push(matches[0])
		}
	}
	return {
		sdkFiles,
		maven: [...new Set([...libs].flatMap((n) => maven[n] ?? []))],
		providers,
		hooks,
		placeholders,
		metadata
	}
}
