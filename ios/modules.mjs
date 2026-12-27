import { uniPushConfig } from '../project.mjs'
import { readConfig } from '../native.mjs'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import plist from 'plist'
import { run } from '../platform.mjs'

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
	'Canvas',
	'Push'
])

export function iosModuleName(key) {
	return Object.hasOwn(iosMapping, key)
		? iosMapping[key]
		: iosSupported.has(key)
			? key
			: undefined
}

export function mergePlist(target, source) {
	for (const [key, value] of Object.entries(source)) {
		if (Array.isArray(value))
			target[key] = [
				...new Map(
					[...(target[key] ?? []), ...value].map((v) => [JSON.stringify(v), v])
				).values()
			]
		else if (
			value &&
			typeof value === 'object' &&
			!(value instanceof Date) &&
			!Buffer.isBuffer(value)
		)
			target[key] = mergePlist(target[key] ?? {}, value)
		else target[key] = value
	}
	return target
}

export function mergePrivacy(target, source) {
	const tracking = target.NSPrivacyTracking === true || source.NSPrivacyTracking === true
	mergePlist(target, source)
	if (tracking) target.NSPrivacyTracking = true
	for (const [key, category, flags] of [
		['NSPrivacyAccessedAPITypes', 'NSPrivacyAccessedAPIType', []],
		[
			'NSPrivacyCollectedDataTypes',
			'NSPrivacyCollectedDataType',
			['NSPrivacyCollectedDataTypeLinked', 'NSPrivacyCollectedDataTypeTracking']
		]
	]) {
		if (!target[key]) continue
		const entries = new Map()
		for (const entry of target[key]) {
			const name = entry[category]
			const previous = entries.get(name) ?? {}
			const merged = mergePlist({ ...previous }, entry)
			for (const flag of flags) if (previous[flag] === true) merged[flag] = true
			entries.set(name, merged)
		}
		target[key] = [...entries.values()]
	}
	return target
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
	const entitlements = mergePlist({}, config.capabilities?.entitlements ?? {})
	mergePlist(info, config.capabilities?.plists ?? {})
	for (const path of [project, join(project, 'nativeResources/ios')]) {
		mergePlist(info, readPlist(join(path, 'Info.plist')))
		mergePlist(entitlements, readPlist(join(path, 'UTS.entitlements')))
	}
	const urlTypes = (config.urltypes ?? '')
		.split(',')
		.map((v) => v.trim())
		.filter(Boolean)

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
	if (names.has('Push')) {
		names.add('Push-UniPush')
		const getui = uniPushConfig(plus, 'ios', info.getui ?? {})
		mergePlist(info, { getui, UIBackgroundModes: ['remote-notification'] })
	}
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
				if (
					(info.weixin?.appid && info.weixin.appid !== appid) ||
					(info.weixin?.UniversalLinks && info.weixin.UniversalLinks !== links)
				)
					throw new Error('微信服务的 AppID 和 UniversalLinks 必须一致')
				const url = URL.parse(links)
				if (url?.protocol !== 'https:')
					throw new Error('微信 UniversalLinks 需要有效的 HTTPS 链接')
				mergePlist(entitlements, {
					'com.apple.developer.associated-domains': ['applinks:' + url.hostname]
				})
				names.add(pod + '-Wechat' + (pay && group !== 'payment' ? '-PaySDK' : ''))
				values[group + '_wechat'] = { appid, universal_links: links }
				info.weixin = { appid, UniversalLinks: links }
				mergePlist(info, {
					CFBundleURLTypes: [{ CFBundleURLName: 'weixin', CFBundleURLSchemes: [appid] }],
					LSApplicationQueriesSchemes: ['weixin', 'weixinULAPI', 'weixinURLParamsAPI']
				})
			} else if (service === 'alipay' && group === 'payment') {
				const existing = info.CFBundleURLTypes?.find(
					(item) => item.CFBundleURLName === 'alixpay'
				)
				const candidates = urlTypes.filter((v) => /^alix\d+$/i.test(v))
				const appid = String(cfg.appid ?? '').trim()
				const scheme =
					cfg.scheme?.trim() ||
					(appid && 'alix' + appid) ||
					existing?.CFBundleURLSchemes?.[0] ||
					(candidates.length === 1 && candidates[0])
				if (!scheme)
					throw new Error(
						'iOS 支付宝请填写 payment.alipay.appid、payment.alipay.scheme 或 Info.plist 的 alixpay 回调 Scheme。请使用支付宝开放平台的应用 ID。'
					)
				if (
					!/^[a-z][a-z0-9.+-]*$/i.test(scheme) ||
					(existing && !existing.CFBundleURLSchemes?.includes(scheme))
				)
					throw new Error('iOS 支付宝回调 Scheme 无效或与 Info.plist 不一致')
				names.add('Payment-AliPay')
				values.payment_alipay = { scheme }
				mergePlist(info, {
					CFBundleURLTypes: existing
						? []
						: [{ CFBundleURLName: 'alixpay', CFBundleURLSchemes: [scheme] }],
					LSApplicationQueriesSchemes: ['alipay', 'alipays']
				})
			} else if (service === 'univerify' && group === 'oauth') {
				const appid =
					cfg.appid?.trim() ||
					info.DCloudConfig?.univerify?.appid?.trim() ||
					readConfig(
						join(project, 'nativeResources/android/manifestPlaceholders.json')
					).GY_APP_ID?.trim()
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
	return {
		names: [...names],
		values,
		info,
		entitlements,
		urlTypes: urlTypes.filter(
			(v) => !info.CFBundleURLTypes?.some((item) => item.CFBundleURLSchemes?.includes(v))
		)
	}
}

export function podDependencies(config, id) {
	const list = config['dependencies-pods'] ?? []
	const sources = config['dependencies-pod-sources'] ?? []
	if (!Array.isArray(list) || !Array.isArray(sources))
		throw new Error(id + ' CocoaPods 依赖和源应为数组')
	const https = (url) => typeof url === 'string' && URL.parse(url)?.protocol === 'https:'
	if (!sources.every(https)) throw new Error(id + ' CocoaPods 源需要 HTTPS 地址')
	const pods = Object.create(null)
	for (const entry of list) {
		const { name, version, source, repo } = entry ?? {}
		if (
			typeof name !== 'string' ||
			!/^[\w.-]+(?:\/[\w.-]+)*$/.test(name) ||
			Object.keys(entry).some((key) => !['version', 'name', 'source', 'repo'].includes(key))
		)
			throw new Error(id + ' CocoaPods 依赖请填写 name、version、source 或 repo')
		let args
		if (repo != null) {
			if (
				!https(repo.git) ||
				Object.entries(repo).some(
					([key, value]) =>
						!['git', 'tag', 'branch', 'commit'].includes(key) ||
						typeof value !== 'string' ||
						!value.trim()
				)
			)
				throw new Error(
					id + ' CocoaPods repo 需要 HTTPS git 地址和可选的 tag、branch 或 commit'
				)
			args = [repo]
		} else {
			if (
				typeof version !== 'string' ||
				!/^(?:(?:~>|>=?|<=?|=|!=)\s*)?\d[\w.-]*$/.test(version)
			)
				throw new Error(id + ' CocoaPods ' + name + ' 需要有效的 version 或 repo')
			if (source != null && !https(source))
				throw new Error(id + ' CocoaPods source 需要 HTTPS 地址')
			args = source ? [version, { source }] : [version]
		}
		if (pods[name] && JSON.stringify(pods[name]) !== JSON.stringify(args))
			throw new Error(id + ' CocoaPods ' + name + ' 依赖配置冲突')
		pods[name] = args
	}
	return { pods, sources }
}

// 插件参数通过 JSON 传递，避免让 Ruby 解释仓库地址和分支名。
export function podfileConfig(dir, sources, targets) {
	const urls = sources.size ? [...new Set(['https://cdn.cocoapods.org/', ...sources])] : []
	writeFileSync(join(dir, 'pods.json'), JSON.stringify({ sources: urls, targets }))
	return `require 'json'
packx = JSON.parse(File.read(File.join(__dir__, 'pods.json')), symbolize_names: true)
packx[:sources].each { |url| source url }
`
}
