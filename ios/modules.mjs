import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import plist from 'plist'
import { run } from '../platform.mjs'
import { mergePlist } from '../ios.mjs'

const iosMapping = {
	'Camera': 'CameraGallery',
	'Record': 'Audio',
	'Gallery': 'CameraGallery',
	'VideoPlayer': 'Video',
	'OAuth': 'Oauth',
	'Webview-x5': null,
	'UniNView': null
}
const iosSupported = new Set([
	'CameraGallery',
	'Video',
	'Barcode',
	'Oauth',
	'Payment',
	'Share',
	'Geolocation',
	'FacialRecognitionVerify',
	'Accelerometer',
	'Contacts',
	'Messaging',
	'Proximity',
	'Fingerprint',
	'FaceId',
	'BlueTooth',
	'Sqlite',
	'IBeacon',
	'Log',
	'File',
	'XMLHttpRequest',
	'Zip',
	'Orientation',
	'Audio',
	'Canvas'
])

export function iosModuleName(key) {
	return Object.hasOwn(iosMapping, key)
		? iosMapping[key]
		: iosSupported.has(key)
			? key
			: undefined
}

export function readPlist(file) {
	if (!file || !existsSync(file)) return {}
	const data = readFileSync(file)
	return plist.parse(
		data.toString('ascii', 0, 6) === 'bplist'
			? run('plutil', ['-convert', 'xml1', '-o', '-', file], { stdio: 'pipe' })
			: data.toString('utf8')
	)
}

// HBuilderX 5.13 起由 SDK 的本地 Pod 管理模块依赖和 feature.plist。
export function iosModulePlan(project, plus, modules, uts) {
	const config = plus.distribute?.ios ?? {}
	const info = mergePlist({}, config.privacyDescription ?? {})
	mergePlist(info, config.capabilities?.plists ?? {})
	for (const path of [project, join(project, 'nativeResources/ios')])
		mergePlist(info, readPlist(join(path, 'Info.plist')))

	const names = new Set([
		'Core',
		'File',
		'XMLHttpRequest',
		'Zip',
		'Orientation',
		'Audio',
		'Canvas'
	])
	for (const key of modules) {
		const name = iosModuleName(key)
		if (!name) continue
		names.add(name)
	}
	if (uts.some((item) => !item.issue) || names.has('FacialRecognitionVerify')) names.add('UTS')
	const sdk = plus.distribute?.sdkConfigs ?? {}
	const values = {}
	const ios = (config) => config && (!config.__platform__ || config.__platform__.includes('ios'))
	const pay = names.has('Payment') && ios(sdk.payment?.weixin)
	for (const [group, pod] of [
		['payment', 'Payment'],
		['share', 'Share'],
		['oauth', 'Oauth'],
		['geolocation', 'Geolocation']
	]) {
		if (!names.has(pod)) continue
		for (const [service, cfg] of Object.entries(sdk[group] ?? {})) {
			if (!ios(cfg)) continue
			if (service === 'weixin' && group !== 'geolocation') {
				const appid = cfg.appid?.trim() || info.weixin?.appid?.trim()
				const links = cfg.UniversalLinks?.trim() || info.weixin?.UniversalLinks?.trim()
				if (!appid || !links) throw new Error('iOS 微信服务需要 appid 和 UniversalLinks')
				if (info.weixin?.appid && info.weixin.appid !== appid)
					throw new Error('微信服务的 AppID 必须一致')
				names.add(pod + '-Wechat' + (pay && group !== 'payment' ? '-PaySDK' : ''))
				values[group + '_wechat'] = { appid, universal_links: links }
				info.weixin = { appid, UniversalLinks: links }
				mergePlist(info, {
					CFBundleURLTypes: [{ CFBundleURLName: 'weixin', CFBundleURLSchemes: [appid] }],
					LSApplicationQueriesSchemes: ['weixin', 'weixinULAPI', 'weixinURLParamsAPI']
				})
			} else if (service === 'alipay' && group === 'payment') {
				const scheme =
					cfg.scheme ||
					(cfg.appid && 'alix' + cfg.appid) ||
					info.CFBundleURLTypes?.find((item) => item.CFBundleURLName === 'alixpay')
						?.CFBundleURLSchemes?.[0]
				if (!scheme)
					throw new Error(
						'iOS 支付宝需要 payment.alipay.scheme 或 Info.plist 的 alixpay 回调 Scheme'
					)
				names.add('Payment-AliPay')
				values.payment_alipay = { scheme }
				mergePlist(info, {
					CFBundleURLTypes: [
						{ CFBundleURLName: 'alixpay', CFBundleURLSchemes: [scheme] }
					],
					LSApplicationQueriesSchemes: ['alipay', 'alipays']
				})
			} else if (service === 'univerify' && group === 'oauth') {
				const appid = cfg.appid?.trim() || info.DCloudConfig?.univerify?.appid?.trim()
				if (!appid)
					throw new Error(
						'iOS 一键登录需要 oauth.univerify.appid 或 Info.plist 的 DCloudConfig.univerify.appid'
					)
				names.add('Oauth-Univerify')
				values.oauth_univerify = { appid }
				mergePlist(info, { DCloudConfig: { univerify: { appid } } })
			} else if (group !== 'geolocation' || service !== 'system') {
				throw new Error('普通 uni-app iOS 尚未适配服务 ' + group + '.' + service)
			}
		}
	}
	return { names: [...names], values, info }
}
