import {
	constants,
	copyFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import plist from 'plist'
import { run } from '../platform.mjs'
import { inspectUniAppPlugins } from '../uniapp-plugins.mjs'
import { debugBasePath } from '../project.mjs'
import { mergePlist, signingInfo } from '../ios.mjs'

const capture = { stdio: 'pipe' }

function files(dir, name) {
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && name.test(entry.name))
		.map((entry) => join(entry.parentPath, entry.name))
}

function controlXml(path, appid, write, debugBase) {
	const xml = new DOMParser().parseFromString(readFileSync(path, 'utf8'), 'application/xml')
	const app = xml.getElementsByTagName('app')[0] ?? xml.getElementsByTagName('HBuilder')[0]
	if (!app?.hasAttribute('appid')) throw new Error('control.xml 缺少 appid')
	if (write) {
		app.setAttribute('appid', appid)
		for (const node of [app, xml.documentElement]) {
			node.removeAttribute('debug')
			node.removeAttribute('syncDebug')
		}
		if (debugBase) {
			xml.documentElement.setAttribute('debug', 'true')
			xml.documentElement.setAttribute('syncDebug', 'true')
		}
		writeFileSync(path, new XMLSerializer().serializeToString(xml))
	} else if (app.getAttribute('appid') !== appid)
		throw new Error('IPA 的 control.xml 与资源 AppID 不匹配')
	else if (
		['debug', 'syncDebug'].some(
			(attr) => (xml.documentElement.getAttribute(attr) === 'true') !== debugBase
		)
	)
		throw new Error('IPA 的 control.xml 调试配置与打包类型不符')
}

function readPlist(file) {
	if (!file || !existsSync(file)) return {}
	const data = readFileSync(file)
	return plist.parse(
		data.toString('ascii', 0, 6) === 'bplist'
			? run('plutil', ['-convert', 'xml1', '-o', '-', file], capture)
			: data.toString('utf8')
	)
}

// HBuilderX 5.13 起由 SDK 的本地 Pod 管理模块依赖和 feature.plist。
function modulePlan(plus, inspection, info) {
	const names = new Set([
		'Core',
		'File',
		'XMLHttpRequest',
		'Zip',
		'Orientation',
		'Audio',
		'Canvas'
	])
	const mapping = {
		'Camera': 'CameraGallery',
		'Record': 'Audio',
		'Gallery': 'CameraGallery',
		'VideoPlayer': 'Video',
		'OAuth': 'Oauth',
		'Webview-x5': null,
		'UniNView': null
	}
	const supported = new Set([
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
	for (const key of inspection.modules) {
		const name = Object.hasOwn(mapping, key) ? mapping[key] : key
		if (name === null) continue
		if (!supported.has(name)) throw new Error('普通 uni-app iOS 未适配模块 ' + key)
		names.add(name)
	}
	if (inspection.nativeUniModules.length || names.has('FacialRecognitionVerify')) names.add('UTS')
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
				const appid = cfg.appid || info.weixin?.appid
				const links = cfg.UniversalLinks || info.weixin?.UniversalLinks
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
				const appid = cfg.appid || info.DCloudConfig?.univerify?.appid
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
	return { names: [...names], values }
}

function addPlugin(plugin, hello, info, entitlements) {
	const { id, bundle, config } = plugin
	const data = bundle.config
	const base = join(hello, 'PackXPlugins', id)
	cpSync(bundle.platformDir, base, { recursive: true })
	const paths = bundle.libraries.map((file) =>
		relative(bundle.platformDir, file).split(sep).join('/')
	)
	const system = (data.frameworks ?? []).filter(
		(p) => !paths.some((item) => basename(item) === p)
	)
	const resources = [...(data.resources ?? []), ...(data.assets ?? [])]
	if (existsSync(join(base, 'BundleResources'))) resources.push('BundleResources/*')
	for (const name of readdirSync(base))
		if (/\.(bundle|xcassets)$/i.test(name)) resources.push(name)
	const pod = {
		name: id,
		version: '1.0.0',
		summary: 'Tao PackX local plugin ' + id,
		authors: 'Tao PackX',
		homepage: pathToFileURL(bundle.root).href,
		license: 'Proprietary',
		source: { git: pathToFileURL(bundle.root).href },
		platforms: { ios: data.deploymentTarget || '13.0' },
		vendored_frameworks: paths.filter((p) => /\.(?:xc)?framework$/i.test(p)),
		vendored_libraries: paths.filter((p) => /\.(a|dylib)$/i.test(p)),
		frameworks: system.filter((p) => p.endsWith('.framework')).map((p) => p.slice(0, -10)),
		libraries: system
			.filter((p) => /\.(dylib|tbd)$/.test(p))
			.map((p) => p.replace(/^lib|\.(dylib|tbd)$/g, '')),
		resources: [...new Set(resources)]
	}
	writeFileSync(join(base, id + '.podspec.json'), JSON.stringify(pod))
	mergePlist(entitlements, data.capabilities?.entitlements ?? {})
	mergePlist(info, data.capabilities?.plists ?? {})
	mergePlist(info, data.plists ?? {})
	mergePlist(info, readPlist(join(base, 'Info.plist')))
	for (const [key, spec] of Object.entries(data.parameters ?? {})) {
		if (!spec.key || config[key] == null) continue
		const path = spec.key.split(':')
		const field = path.pop()
		let target = info
		for (const item of path) target = target[item] ??= {}
		target[field] = spec.value
			? spec.value.replace(/\$\{([^}]+)\}/g, (_, name) => config[name] ?? '')
			: config[key]
	}
	const entry = { plugins: data.plugins }
	if (data.hooksClass) entry.hooksClass = data.hooksClass
	mergePlist(info, { dcloud_uniplugins: [entry] })
	return "  pod '" + id + "', :path => 'PackXPlugins/" + id + "'"
}

function applyAppIcon(hello, icon) {
	const catalogs = files(hello, /^Contents\.json$/).filter((p) =>
		p.includes('AppIcon.appiconset')
	)
	if (catalogs.length !== 1) throw new Error('HBuilder-Hello 中未找到唯一的 AppIcon.appiconset')
	const file = catalogs[0]
	const data = JSON.parse(readFileSync(file, 'utf8'))
	for (const [i, item] of data.images.entries()) {
		const size = Math.round(parseFloat(item.size) * parseFloat(item.scale || '1'))
		item.filename = 'tao-icon-' + i + '.png'
		run('sips', [
			'-s',
			'format',
			'png',
			'-z',
			String(size),
			String(size),
			icon,
			'--out',
			join(dirname(file), item.filename)
		])
	}
	writeFileSync(file, JSON.stringify(data))
}

export function prepareUniAppIos({
	project,
	resources,
	manifest,
	sdkPath,
	appKey,
	bundle,
	workspace,
	allowMissingPlugins = false,
	debugBase = false,
	icon
}) {
	if (!appKey?.trim()) throw new Error('普通 uni-app iOS 打包需要 DCloud AppKey')
	if (!/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(bundle))
		throw new Error('请填写合法的 Bundle ID')
	const exported = JSON.parse(readFileSync(join(resources, 'www/manifest.json'), 'utf8'))
	if (exported.id !== manifest.appid || !/^[\w-][\w.-]*$/.test(exported.id))
		throw new Error('导出资源 AppID 与项目不一致')
	if (
		!/^\d+$/.test(String(exported.version?.code)) ||
		String(exported.version.code) !== String(manifest.versionCode)
	)
		throw new Error('iOS 导出资源版本号与项目不一致')
	const inspection = inspectUniAppPlugins(project, { platform: 'ios', resources, workspace })
	const skipped = inspection.issues.filter(
		(issue) =>
			inspection.nativePlugins.some((plugin) => plugin.issue === issue && plugin.skippable) ||
			inspection.nativeUniModules.some((module) => module.issue === issue && module.skippable)
	)
	const hard = inspection.issues.filter((issue) => !skipped.includes(issue))
	if (hard.length || (inspection.issues.length && !allowMissingPlugins))
		throw new Error(inspection.issues.join('\n'))
	const plugins = {
		...inspection,
		nativePlugins: inspection.nativePlugins.filter((plugin) => plugin.bundle),
		nativeUniModules: inspection.nativeUniModules.filter(
			(module) => !skipped.includes(module.issue)
		),
		skipped
	}
	const dir = join(
		workspace,
		'.local/build',
		debugBase ? 'ios-uniapp-base' : 'ios-uniapp',
		bundle
	)
	const hello = join(dir, 'HBuilder-Hello')
	// SDK 的 Pod 安装脚本会修改 feature.plist，避免更改用户下载的原件。
	rmSync(dir, { recursive: true, force: true })
	mkdirSync(dir, { recursive: true })
	for (const name of ['SDK', 'HBuilder-Hello', 'uniapp.podspec']) {
		cpSync(join(sdkPath, name), join(dir, name), {
			recursive: true,
			mode: constants.COPYFILE_FICLONE,
			filter: (path) =>
				!['Pods', 'build', 'DerivedData', 'Podfile.lock', 'xcuserdata'].includes(
					basename(path)
				)
		})
	}
	const pbx = join(hello, 'HBuilder-Hello.xcodeproj/project.pbxproj')
	const settings = readFileSync(pbx, 'utf8')
	const fileFor = (name) => {
		const match = settings.match(new RegExp('\\b' + name + '\\s*=\\s*([^;]+);'))
		const value = match?.[1]
			.trim()
			.replace(/^"|"$/g, '')
			.replace(/^\$\((?:SRCROOT|PROJECT_DIR)\)\//, '')
		if (!value || value.includes('$(')) return
		const path = resolve(hello, value)
		if (!path.startsWith(resolve(hello) + sep))
			throw new Error('HBuilder-Hello 工程配置不在工作目录内')
		return path
	}
	const plistPath = fileFor('INFOPLIST_FILE')
	if (!plistPath || !existsSync(plistPath))
		throw new Error('无法定位 HBuilder-Hello 工程的 INFOPLIST_FILE')
	const controls = files(hello, /^control\.xml$/i).filter(
		(path) => !path.includes(sep + 'apps' + sep)
	)
	if (controls.length !== 1) throw new Error('HBuilder-Hello 应包含唯一的 control.xml')
	controlXml(controls[0], exported.id, true, debugBase)
	const folder = dirname(controls[0])
	const pandora = basename(folder) === 'Pandora' ? folder : join(folder, 'Pandora')
	if (!existsSync(pandora)) throw new Error('未找到 HBuilder-Hello 中的 Pandora 目录')
	const apps = join(pandora, 'apps')
	rmSync(apps, { recursive: true, force: true })
	cpSync(join(resources, 'www'), join(apps, exported.id, 'www'), { recursive: true })
	if (icon) applyAppIcon(hello, icon)
	const plus = manifest['app-plus']
	const ios = plus.distribute?.ios ?? {}
	const info = readPlist(plistPath)
	const entitlementFile = fileFor('CODE_SIGN_ENTITLEMENTS') || join(hello, 'PackX.entitlements')
	const entitlements = readPlist(entitlementFile)
	mergePlist(info, ios.privacyDescription ?? {})
	mergePlist(info, ios.capabilities?.plists ?? {})
	mergePlist(entitlements, ios.capabilities?.entitlements ?? {})
	if (ios.urlschemewhitelist)
		mergePlist(info, {
			LSApplicationQueriesSchemes: ios.urlschemewhitelist.split(',').map((v) => v.trim())
		})
	if (ios.urltypes)
		mergePlist(info, {
			CFBundleURLTypes: [
				{
					CFBundleURLName: bundle,
					CFBundleURLSchemes: ios.urltypes.split(',').map((v) => v.trim())
				}
			]
		})
	for (const path of [project, join(project, 'nativeResources/ios')]) {
		mergePlist(info, readPlist(join(path, 'Info.plist')))
		mergePlist(entitlements, readPlist(join(path, 'UTS.entitlements')))
	}
	const { names, values } = modulePlan(plus, plugins, info)
	const localPods = plugins.nativePlugins.map((plugin) =>
		addPlugin(plugin, hello, info, entitlements)
	)
	const uts = join(hello, 'UTSPlugins')
	for (const module of plugins.nativeUniModules) {
		cpSync(module.platformDir, join(uts, module.name, 'app-ios'), { recursive: true })
		mergePlist(entitlements, readPlist(join(module.platformDir, 'UTS.entitlements')))
	}
	const podFile = join(hello, 'Podfile')
	let pod = readFileSync(podFile, 'utf8')
	const subspecs = /^\s*uniapp_subspecs\s*=\s*\[[\s\S]*?\]/m
	const target = /^\s*target\s+['"]HBuilder['"]\s+do\s*$/m
	if (!subspecs.test(pod) || !target.test(pod))
		throw new Error('请使用含 uniapp_subspecs 和 HBuilder target 的官方 Podfile')
	const platform = /^\s*platform\s+:ios,\s*['"]([\d.]+)['"]/m
	const deployment = Math.max(
		Number(pod.match(platform)?.[1] ?? 13),
		Number(ios.deploymentTarget ?? 13),
		...plugins.nativeUniModules.map((m) => Number(m.config?.deploymentTarget ?? 13)),
		...plugins.nativePlugins.map((p) => Number(p.bundle.config.deploymentTarget ?? 13))
	)
	pod = pod
		.replace(subspecs, () => '\nuniapp_subspecs = ' + JSON.stringify(names))
		.replace(platform, "\nplatform :ios, '" + deployment + "'")
		.replace(target, (match) => match + '\n' + localPods.join('\n'))
	writeFileSync(podFile, pod)
	writeFileSync(
		join(hello, 'uniapp_config.rb'),
		"require 'json'\nUNIAPP_PLIST_VALUES = JSON.parse(File.read(File.join(__dir__, 'packx.json')), symbolize_names: true).freeze\n"
	)
	writeFileSync(join(hello, 'packx.json'), JSON.stringify(values))
	Object.assign(info, {
		dcloud_appkey: appKey.trim(),
		CFBundleDisplayName: exported.name,
		CFBundleIdentifier: bundle,
		CFBundleShortVersionString: exported.version.name,
		CFBundleVersion: String(exported.version.code)
	})
	if (debugBase) info.UIFileSharingEnabled = true
	writeFileSync(plistPath, plist.build(info))
	writeFileSync(entitlementFile, plist.build(entitlements))
	return { dir, hello, plistPath, entitlementFile, exported, plugins, deployment, debugBase }
}

export function verifyUniAppIos(app, info, plan, bundle, appKey) {
	const { exported, plugins } = plan
	const pandora = join(app, 'Pandora')
	const control = join(app, 'control.xml')
	controlXml(
		existsSync(control) ? control : join(pandora, 'control.xml'),
		exported.id,
		false,
		plan.debugBase
	)
	const www = join(pandora, 'apps', exported.id, 'www')
	const manifest = JSON.parse(readFileSync(join(www, 'manifest.json'), 'utf8'))
	if (
		info.CFBundleIdentifier !== bundle ||
		String(info.CFBundleVersion) !== String(exported.version.code) ||
		info.CFBundleShortVersionString !== exported.version.name ||
		info.dcloud_appkey !== appKey.trim() ||
		(plan.debugBase && !info.UIFileSharingEnabled) ||
		manifest.id !== exported.id ||
		String(manifest.version?.code) !== String(exported.version.code) ||
		['app-service.js', 'app-config.js'].some((file) => !existsSync(join(www, file)))
	)
		throw new Error('IPA 标识、版本、AppKey 或发行资源校验失败')
	if (plugins.nativePlugins.length) {
		const entries = (info.dcloud_uniplugins ?? []).flatMap((entry) => entry.plugins)
		const binaries = [join(app, info.CFBundleExecutable)]
		const frameworks = join(app, 'Frameworks')
		if (existsSync(frameworks))
			for (const item of readdirSync(frameworks)) {
				if (item.endsWith('.framework'))
					binaries.push(join(frameworks, item, basename(item, '.framework')))
			}
		const pending = new Set()
		for (const plugin of plugins.nativePlugins)
			for (const expected of plugin.bundle.config.plugins) {
				if (
					!entries.some(
						(p) =>
							p.name === expected.name &&
							p.type === expected.type &&
							p.class === expected.class
					)
				)
					throw new Error('IPA 缺少原生插件注册 ' + expected.name)
				pending.add(expected.class.split('.').at(-1))
			}
		for (const path of binaries) {
			if (!pending.size) break
			const data = readFileSync(path)
			for (const name of pending) if (data.includes(name)) pending.delete(name)
		}
		if (pending.size) throw new Error('IPA 缺少原生插件实现 ' + [...pending].join(', '))
	}
}

export async function buildUniAppIos(options) {
	const { workspace, bundle, profile, icon, appKey } = options
	if (process.platform !== 'darwin') throw new Error('iOS 本地打包需要 macOS 和 Xcode')
	run('xcodebuild', ['-checkFirstLaunchStatus'], capture)
	run('xcrun', ['--sdk', 'iphoneos', '--show-sdk-path'], capture)
	if (!profile || !existsSync(resolve(profile)))
		throw new Error('请选择有效的 .mobileprovision 描述文件')
	if (icon && (!existsSync(icon) || !/\.(png|jpe?g)$/i.test(icon)))
		throw new Error('请指定存在的 PNG 或 JPEG 图标')
	const mobile = plist.parse(run('security', ['cms', '-D', '-i', resolve(profile)], capture))
	const sign = signingInfo(
		mobile,
		bundle,
		run('security', ['find-identity', '-v', '-p', 'codesigning'], capture),
		Date.now(),
		options.debugBase
	)
	const plan = prepareUniAppIos(options)
	const { hello, dir, exported } = plan
	const installed = join(homedir(), 'Library/MobileDevice/Provisioning Profiles')
	mkdirSync(installed, { recursive: true })
	copyFileSync(resolve(profile), join(installed, sign.uuid + '.mobileprovision'))
	const env = { ...process.env }
	delete env.ELECTRON_RUN_AS_NODE
	delete env.TAO_PACKX_APPKEY
	process.send?.({ step: 2 })
	console.log('[2/3] 安装 iOS 模块并通过 Xcode 归档', bundle, sign.method)
	// 签名仅作用在 app target 上，避免给 Pod 依赖指定主应用描述文件。
	const signing = {
		PRODUCT_BUNDLE_IDENTIFIER: bundle,
		DEVELOPMENT_TEAM: sign.team,
		CODE_SIGN_STYLE: 'Manual',
		CODE_SIGN_IDENTITY: sign.identity,
		PROVISIONING_PROFILE_SPECIFIER: sign.uuid,
		CODE_SIGN_ENTITLEMENTS: relative(hello, plan.entitlementFile),
		IPHONEOS_DEPLOYMENT_TARGET: String(plan.deployment),
		CURRENT_PROJECT_VERSION: String(exported.version.code),
		MARKETING_VERSION: exported.version.name
	}
	writeFileSync(join(hello, 'packx-signing.json'), JSON.stringify(signing))
	writeFileSync(
		join(hello, 'Podfile'),
		`
require 'xcodeproj'
require 'json'
app_project = Xcodeproj::Project.open(File.join(__dir__, 'HBuilder-Hello.xcodeproj'))
app_target = app_project.targets.find { |t| t.name == 'HBuilder' }
settings = JSON.parse(File.read(File.join(__dir__, 'packx-signing.json')))
app_target.build_configurations.each do |config|
  config.build_settings.delete_if { |key, _| key.start_with?('PROVISIONING_PROFILE', 'CODE_SIGN_IDENTITY') }
  config.build_settings.merge!(settings)
end
app_project.save
`,
		{ flag: 'a' }
	)
	run('pod', ['install', '--no-repo-update'], { cwd: hello, env })
	const workspacePath = join(hello, 'HBuilder-Hello.xcworkspace')
	const archive = join(dir, 'HBuilder-Hello.xcarchive')
	const exportPath = join(dir, 'export')
	run(
		'xcodebuild',
		[
			'-workspace',
			workspacePath,
			'-scheme',
			'HBuilder',
			'-configuration',
			'Release',
			'-sdk',
			'iphoneos',
			'-destination',
			'generic/platform=iOS',
			'-derivedDataPath',
			join(dir, 'DerivedData'),
			'-archivePath',
			archive,
			'archive'
		],
		{ env }
	)
	const settings = join(dir, 'ExportOptions.plist')
	writeFileSync(
		settings,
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
			archive,
			'-exportPath',
			exportPath,
			'-exportOptionsPlist',
			settings
		],
		{ env }
	)
	process.send?.({ step: 3 })
	console.log('[3/3] 校验 IPA 签名、版本、AppKey、发行资源和原生插件')
	const ipa = files(exportPath, /\.ipa$/)
	if (ipa.length !== 1) throw new Error('未找到本次唯一的 IPA 产物')
	const payload = join(dir, 'verify/Payload')
	run('ditto', ['-x', '-k', ipa[0], dirname(payload)])
	const apps = readdirSync(payload).filter((p) => p.endsWith('.app'))
	if (apps.length !== 1) throw new Error('IPA 主应用结构不正确')
	const app = join(payload, apps[0])
	run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app])
	verifyUniAppIos(app, readPlist(join(app, 'Info.plist')), plan, bundle, appKey)
	const skipped = plan.plugins.skipped
	const file = plan.debugBase
		? debugBasePath(options.project, 'ios')
		: join(
				process.env.TAO_PACKX_OUTPUT || join(workspace, 'output'),
				[bundle, exported.version.code, sign.method].join('-') +
					(skipped.length ? '-risk.ipa' : '.ipa')
			)
	mkdirSync(dirname(file), { recursive: true })
	copyFileSync(ipa[0], file)
	process.send?.({ file })
	if (skipped.length)
		console.warn(
			'风险包：已跳过缺少离线原生实现的插件\n' +
				skipped.join('\n') +
				'\n相关功能可能不可用或导致运行时错误'
		)
	console.log('普通 uni-app iOS 打包完成', file)
}
