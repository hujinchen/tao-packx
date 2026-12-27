import {
	constants,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import plist from 'plist'
import { readPlist, mergePlist, podfileConfig } from './modules.mjs'
import { inspectUniAppPlugins, pluginsForBuild, pluginSourceFiles } from '../uniapp-plugins.mjs'
import { archiveIos, verifyIosArchive, writeAppIcons } from '../ios.mjs'

export function alipayFromIpa(file, appid, bundle) {
	if (process.platform !== 'darwin') throw new Error('读取参考 IPA 需要 macOS')
	if (!/^[\w-][\w.-]*$/.test(appid ?? '')) throw new Error('请填写有效的项目 AppID')
	if (!bundle) throw new Error('请用 --bundle 指定参考 IPA 的 Bundle ID')
	const dir = mkdtempSync(join(tmpdir(), 'packx-alipay-'))
	try {
		const app = verifyIosArchive(resolve(file), dir)
		const info = readPlist(join(app, 'Info.plist'))
		const manifest = join(app, 'Pandora/apps', appid, 'www/manifest.json')
		if (
			info.CFBundleIdentifier !== bundle ||
			!existsSync(manifest) ||
			JSON.parse(readFileSync(manifest, 'utf8')).id !== appid
		)
			throw new Error('参考 IPA 的 Bundle ID 或 AppID 与当前项目不一致')
		const schemes = info.CFBundleURLTypes?.filter(
			(t) => t.CFBundleURLName === 'alixpay'
		).flatMap((t) => t.CFBundleURLSchemes)
		if (schemes?.length !== 1 || !schemes[0])
			throw new Error('参考 IPA 中没有唯一的 alixpay 回调 Scheme')
		return schemes[0]
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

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
		dependencies: Object.fromEntries(
			Object.entries(bundle.dependencies.pods).map(([name, args]) => [
				name,
				args.filter((arg) => typeof arg === 'string')
			])
		),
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

export function prepareUniAppIos({
	project,
	resources,
	manifest,
	sdkPath,
	appKey,
	bundle,
	workspace,
	sign,
	allowMissingPlugins = false,
	debugBase = false,
	icons,
	inspection = inspectUniAppPlugins(project, {
		platform: 'ios',
		resources,
		workspace,
		source: manifest
	})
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
	const plugins = pluginsForBuild(inspection, allowMissingPlugins)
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
	const www = join(resources, 'www')
	const excluded = new Set(pluginSourceFiles(www).map((file) => join(www, file)))
	cpSync(www, join(apps, exported.id, 'www'), {
		recursive: true,
		filter: (file) => !excluded.has(file)
	})
	if (icons?.preview) {
		const catalogs = files(hello, /^Contents\.json$/).filter(
			(p) => basename(dirname(p)) === 'AppIcon.appiconset'
		)
		if (catalogs.length !== 1)
			throw new Error('HBuilder-Hello 中未找到唯一的 AppIcon.appiconset')
		writeAppIcons(dirname(catalogs[0]), icons)
	}
	const plus = manifest['app-plus']
	const ios = plus.distribute?.ios ?? {}
	const info = readPlist(plistPath)
	const entitlementFile = fileFor('CODE_SIGN_ENTITLEMENTS') || join(hello, 'PackX.entitlements')
	const entitlements = readPlist(entitlementFile)
	const { names, values, urlTypes } = plugins.modulePlan
	mergePlist(entitlements, plugins.modulePlan.entitlements)
	if (ios.urlschemewhitelist)
		mergePlist(info, {
			LSApplicationQueriesSchemes: ios.urlschemewhitelist.split(',').map((v) => v.trim())
		})
	if (urlTypes.length)
		mergePlist(info, {
			CFBundleURLTypes: [
				{
					CFBundleURLName: bundle,
					CFBundleURLSchemes: urlTypes
				}
			]
		})
	mergePlist(info, plugins.modulePlan.info)
	const localPods = []
	const sources = new Set()
	const external = Object.create(null)
	for (const plugin of plugins.nativePlugins) {
		localPods.push(addPlugin(plugin, hello, info, entitlements))
		const { pods, sources: urls } = plugin.bundle.dependencies
		for (const url of urls) sources.add(url)
		for (const [name, args] of Object.entries(pods)) {
			// 指定源或 Git 仓库的依赖只能在 Podfile 中声明。
			if (typeof args.at(-1) !== 'object') continue
			if (external[name] && JSON.stringify(external[name]) !== JSON.stringify(args))
				throw new Error('CocoaPods ' + name + ' 仓库配置冲突')
			external[name] = args
		}
	}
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
	if (sources.size || Object.keys(external).length) {
		pod = podfileConfig(hello, sources, { HBuilder: external }) + pod
		localPods.push('  packx[:targets][:HBuilder].each { |lib, args| pod lib.to_s, *args }')
	}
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
	if (names.includes('Push')) {
		if (!sign?.aps) throw new Error('UniPush 需要带 aps-environment 的描述文件')
		entitlements['aps-environment'] = sign.aps
	}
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
	if (
		plugins.modulePlan.names.includes('Push') &&
		['appid', 'appkey', 'appsecret'].some(
			(key) => info.getui?.[key] !== plugins.modulePlan.info.getui[key]
		)
	)
		throw new Error('IPA 的 UniPush 配置与项目不匹配')
	const { values, info: expected } = plugins.modulePlan
	if (
		values.oauth_univerify &&
		info.DCloudConfig?.univerify?.appid !== values.oauth_univerify.appid
	)
		throw new Error('IPA 的一键登录应用 ID 与项目不匹配')
	const usesWeixin = Object.keys(values).some((key) => key.endsWith('_wechat'))
	for (const [name, scheme] of [
		['alixpay', values.payment_alipay?.scheme],
		['weixin', usesWeixin && expected.weixin.appid]
	]) {
		if (
			scheme &&
			!info.CFBundleURLTypes?.some(
				(item) => item.CFBundleURLName === name && item.CFBundleURLSchemes?.includes(scheme)
			)
		)
			throw new Error('IPA 缺少匹配的 ' + name + ' 回调 Scheme')
	}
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

export function buildUniAppIos(options) {
	const { bundle, profile, appKey, sign } = options
	const plan = prepareUniAppIos(options)
	const { hello, dir, exported } = plan
	process.send?.({ step: 2, buildDir: dir })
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
	const { ipa, binary } = archiveIos({ dir, profile, bundle, sign, hello })
	verifyUniAppIos(binary, readPlist(join(binary, 'Info.plist')), plan, bundle, appKey)
	return {
		ipa,
		binary,
		dir: hello,
		version: exported.version,
		skipped: plan.plugins.skipped,
		domains: readPlist(plan.entitlementFile)['com.apple.developer.associated-domains'],
		modules: plan.plugins.modulePlan.names,
		plugins: [
			...plan.plugins.nativePlugins.map((p) => p.id),
			...plan.plugins.nativeUniModules.map((p) => p.name)
		]
	}
}
