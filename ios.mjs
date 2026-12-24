import { createHash } from 'node:crypto'
import {
	createReadStream,
	existsSync,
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
import { writeProject } from './ios/xcode.mjs'

const sdkFolder = 'uni-app-x-sdk-vapor-ios'
const archive = 'UniAppXSDK-iOS-Vapor@5.38.zip'
const sdkHash = 'a7cd52f5d248fce856575bbcaf9a009821cea152f6823658b1ac12b7f1cd5d8b'
const capture = { stdio: 'pipe' }

export function checkXcode(classic = false) {
	if (process.platform !== 'darwin') throw new Error('iOS 本地打包需要 macOS 和 Xcode')
	run('xcodebuild', ['-checkFirstLaunchStatus'], capture)
	run('xcrun', ['--sdk', 'iphoneos', '--show-sdk-path'], capture)
	if (classic) {
		if (!(Number(run('xcodebuild', ['-version'], capture).match(/Xcode (\d+)/)?.[1]) >= 26))
			throw new Error('普通 uni-app iOS 需要 Xcode 26 及以上版本')
		run('pod', ['--version'], capture)
	}
}

export function iosEnvironment(workspace) {
	checkXcode()
	const sdk = join(workspace, '.local/ios-sdk', sdkFolder, 'SDK')
	return {
		sdk,
		ready: ['ExtApiSrc/UTSOC.mm', 'libs/DCloudUniappRuntime.xcframework/Info.plist'].every(
			(p) => existsSync(join(sdk, p))
		)
	}
}

export async function setupIos(workspace) {
	const { sdk, ready } = iosEnvironment(workspace)
	if (ready) return console.log('iOS SDK 已就绪', sdk)
	const downloads = join(workspace, '.local/downloads')
	mkdirSync(downloads, { recursive: true })
	const zip = join(downloads, archive)
	async function digest() {
		if (!existsSync(zip)) return ''
		const hash = createHash('sha256')
		for await (const chunk of createReadStream(zip)) hash.update(chunk)
		return hash.digest('hex')
	}
	if ((await digest()) !== sdkHash) {
		console.log('下载 iOS Vapor SDK 5.38，约 742 MB')
		run('curl', [
			'-fL',
			'--retry',
			'2',
			'--connect-timeout',
			'20',
			'--speed-limit',
			'1024',
			'--speed-time',
			'40',
			'-o',
			zip,
			'https://web-ext-storage.dcloud.net.cn/uni-app-x/sdk/iOS-Vapor/' + archive
		])
		if ((await digest()) !== sdkHash) throw new Error('iOS SDK SHA-256 校验失败，已停止解压')
	}
	mkdirSync(dirname(dirname(sdk)), { recursive: true })
	run('unzip', ['-qo', zip, sdkFolder + '/SDK/*', '-d', dirname(dirname(sdk))])
	if (!iosEnvironment(workspace).ready) throw new Error('iOS SDK 安装不完整')
	console.log('iOS SDK 已就绪', sdk)
}

export function signingInfo(profile, bundle, identities, now = Date.now()) {
	if (!/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(bundle ?? ''))
		throw new Error('请填写合法的 Bundle ID，例如 com.example.demo')
	if (!profile?.Entitlements || !Array.isArray(profile.ApplicationIdentifierPrefix))
		throw new Error('无效的 iOS 描述文件或缺少应用标识权限')
	const entitlements = profile.Entitlements
	const app = entitlements?.['application-identifier']
	const prefix = profile.ApplicationIdentifierPrefix?.[0]
	const expected = prefix + '.' + bundle
	if (
		!app ||
		!(app === expected || (app.endsWith('.*') && expected.startsWith(app.slice(0, -1))))
	)
		throw new Error('描述文件与 Bundle ID 不匹配')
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
	const method = entitlements['get-task-allow']
		? 'debugging'
		: profile.ProvisionsAllDevices
			? 'enterprise'
			: profile.ProvisionedDevices?.length
				? 'release-testing'
				: 'app-store-connect'
	return { uuid: profile.UUID, team: profile.TeamIdentifier[0], identity, method }
}

function files(dir) {
	if (!existsSync(dir)) return []
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((p) => p.isFile() && !p.name.startsWith('.'))
		.map((p) => join(p.parentPath, p.name))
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

const base =
	'uni-getAppAuthorizeSetting uni-getAppBaseInfo uni-getDeviceInfo uni-getSystemInfo uni-getSystemSetting uni-openAppAuthorizeSetting uni-prompt uni-rpx2px uni-storage uni-theme uni-getElementById uni-crash uni-privacy uni-dialogPage uni-event uni-exit uni-actionSheet uni-modal uni-form uni-convert2AbsFullPath uni-uasm uni-secure-network'.split(
		' '
	)
const builtIn = new Set(
	'uni-image uni-text uni-view uni-scroll-view uni-list-view uni-waterflow uni-swiper uni-page-container uni-navigator uni-match-media uni-progress uni-picker uni-rich-text uni-rich-text-native uni-getAccessibilityInfo'.split(
		' '
	)
)
const dependencies = {
	'uni-previewImage': ['uni-media'],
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

export function prepareIos(project, resources, manifest, sdk, dir) {
	mkdirSync(dir, { recursive: true })
	const info = {
		'CFBundleDisplayName': manifest.name,
		'CFBundleShortVersionString': manifest.version.name,
		'CFBundleVersion': String(manifest.version.code),
		'UILaunchScreen': {},
		'NSAppTransportSecurity': { NSAllowsArbitraryLoads: true },
		'UIFileSharingEnabled': true,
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
			ipatype: 2,
			uniRuntimeVersion: '5.38',
			channel: 'appstore',
			initPrivacyAuthorization: true
		}
	}
	const appResources = []
	const entitlements = {}
	const privacy = {}
	const loadPlist = (path, target) => {
		if (existsSync(path)) mergePlist(target, plist.parse(readFileSync(path, 'utf8')))
	}
	const config = (path) => (existsSync(path) ? parse(readFileSync(path, 'utf8')) : {})
	const modules = manifest['app-ios']?.distribute?.modules ?? {}
	const selected = new Set(base)
	for (const name of Object.keys(modules)) {
		if (
			[
				'uni-ad',
				'uni-push',
				'uni-verify',
				'uni-facialRecognitionVerify',
				'uni-payment',
				'uni-oauth',
				'uni-share',
				'uni-map',
				'uni-location',
				'uni-getLocation'
			].includes(name)
		) {
			throw new Error('iOS 暂未适配需要账号或专用原生配置的模块 ' + name)
		}
		if (!builtIn.has(name)) selected.add(name)
	}
	for (const name of selected) {
		if (
			/^uni-(?:payment|oauth|share|push|ad(?:-|$)|verify|facial|map(?:-|$)|location(?:-|$))/.test(
				name
			)
		)
			throw new Error('iOS 尚未适配需要账号或专用原生配置的模块 ' + name)
		for (const dep of dependencies[name] ?? []) selected.add(dep)
	}
	selected.delete('uni-canvas')
	selected.delete('uni-editor')
	selected.delete('uni-cloud-client')
	selected.delete('uni-install-wgt')
	const sourceDir = join(sdk, 'ExtApiSrc')
	const allSources = files(sourceDir).filter((p) => p.endsWith('.swift'))
	const sources = []
	for (const name of selected) {
		const matches = allSources.filter((p) => basename(p).startsWith(name + '-'))
		if (!matches.length) throw new Error('iOS SDK 中未找到模块源码 ' + name)
		sources.push(...matches)
	}
	const registry = {
		hooksClasses: ['UTSSDKModulesDCloudUniCrashCrashManagerHookProxy'],
		components: [
			{ delegateClass: 'UniInputElementRegister' },
			{ delegateClass: 'UniTextareaElementRegister' }
		]
	}
	const libraryPaths = files(join(sdk, 'libs'))
		.filter(
			(p) => p.endsWith('/Info.plist') && /\.(xcframework|framework)\/Info.plist$/.test(p)
		)
		.map(dirname)
	const libraries = new Set([
		'DCloudUTSFoundation',
		'DCloudUniappRuntime',
		'SDWebImage',
		'KSCrash',
		'DCloudUniExtComponent'
	])
	const nativeLibraries = new Set()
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
		if (data['dependencies-pods']?.length)
			throw new Error(
				entry.name + ' 依赖 CocoaPods，当前 iOS 本地流程仅支持插件自带的 Frameworks/Libs'
			)
		const name =
			'unimodule' +
			entry.name
				.split('-')
				.map((s) => s[0].toUpperCase() + s.slice(1))
				.join('')
		if (!/^[a-zA-Z]\w+$/.test(name)) throw new Error('无效的 iOS 插件名 ' + entry.name)
		const pluginSources = files(join(folder, 'src')).filter((p) =>
			/\.(swift|m|mm|c|cpp)$/.test(p)
		)
		if (!pluginSources.length) throw new Error(entry.name + ' 没有导出 iOS 原生源码')
		plugins.push({ name, id: entry.name, folder, data, sources: pluginSources })
		overlays.push(folder)
		mergePlist(info, data.plists ?? {})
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
			if (
				path.endsWith('/Info.plist') &&
				/\.(xcframework|framework)\/Info.plist$/.test(path)
			) {
				libraryPaths.push(dirname(path))
				libraries.add(basename(dirname(path)).replace(/\.(xcframework|framework)$/, ''))
			}
			if (path.endsWith('.a')) nativeLibraries.add(path)
		}
		if (Number(data.deploymentTarget ?? 15) > 15)
			console.log(entry.name + ' 最低 iOS ' + data.deploymentTarget)
	}
	for (const folder of overlays) {
		loadPlist(join(folder, 'Info.plist'), info)
		loadPlist(join(folder, 'UTS.entitlements'), entitlements)
		loadPlist(join(folder, 'PrivacyInfo.xcprivacy'), privacy)
		const res = join(folder, 'Resources')
		if (existsSync(res))
			for (const name of readdirSync(res))
				if (!name.startsWith('.')) appResources.push(join(res, name))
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
	if (selected.has('uni-media') || selected.has('uni-camera'))
		for (const name of [
			'DCloudPermissionAlbum',
			'DCloudPermissionCamera',
			'DCloudPermissionMicrophone'
		])
			libraries.add(name)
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
		linked.push(path)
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
	for (const name of ['uni-live-player', 'uni-live-pusher'])
		if (selected.has(name))
			registry.components.push({
				delegateClass:
					name === 'uni-live-player'
						? 'UniLivePlayerElementRegister'
						: 'UniLivePusherElementRegister'
			})
	loadPlist(join(sourceDir, 'PrivacyInfo.xcprivacy'), privacy)
	const sdkApps = join(dir, 'uni-app-x/apps')
	rmSync(join(dir, 'uni-app-x'), { recursive: true, force: true })
	cpSync(resources, join(sdkApps, manifest.id), { recursive: true })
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
	info['uniapp-x'].ipatype = 2
	info['uniapp-x'].uniRuntimeVersion = '5.38'
	writeFileSync(join(dir, 'Info.plist'), plist.build(info))
	writeFileSync(join(dir, 'App.entitlements'), plist.build(entitlements))
	const targets = []
	const commonSettings = {
		FRAMEWORK_SEARCH_PATHS: [
			'$(inherited)',
			'$(BUILT_PRODUCTS_DIR)',
			...new Set(linked.filter((p) => p.endsWith('.framework')).map(dirname))
		],
		HEADER_SEARCH_PATHS: [
			'$(inherited)',
			join(sdk, 'Headers'),
			...new Set(files(join(sdk, 'Headers')).map(dirname))
		]
	}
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
			resources: [join(folder, 'uts-config.json')],
			libraries: linked,
			depends,
			settings: commonSettings
		})
	}
	targets.push({
		name: 'PackX',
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
	return {
		targets,
		deploymentTarget: String(
			Math.max(15, ...plugins.map((p) => Number(p.data.deploymentTarget ?? 15)))
		),
		modules: [...selected],
		plugins: plugins.map((p) => p.id)
	}
}

export async function buildIos({ project, bundle, profile, icon, workspace }) {
	const begin = Date.now()
	const { sdk, ready } = iosEnvironment(workspace)
	if (!ready) throw new Error('请先安装 iOS 工具链：node setup.mjs --platform ios')
	if (!profile || !existsSync(resolve(profile)))
		throw new Error('请选择有效的 .mobileprovision 描述文件')
	const mobile = plist.parse(run('security', ['cms', '-D', '-i', resolve(profile)], capture))
	const sign = signingInfo(
		mobile,
		bundle,
		run('security', ['find-identity', '-v', '-p', 'codesigning'], capture)
	)
	if (icon && (!existsSync(icon) || !/\.(png|jpe?g)$/i.test(icon)))
		throw new Error('请指定存在的 PNG 或 JPEG 图标')
	const { resources, manifest } = exportApp(project, 'ios')
	if (!/^\d+$/.test(String(manifest.version.code))) throw new Error('iOS versionCode 必须是整数')
	const dir = join(workspace, '.local/build/ios', bundle)
	const plan = prepareIos(project, resources, manifest, sdk, dir)
	const app = plan.targets.at(-1)
	Object.assign(app.settings, {
		PRODUCT_BUNDLE_IDENTIFIER: bundle,
		DEVELOPMENT_TEAM: sign.team,
		CODE_SIGN_STYLE: 'Manual',
		CODE_SIGN_IDENTITY: sign.identity,
		PROVISIONING_PROFILE_SPECIFIER: sign.uuid
	})
	if (icon) {
		const assets = join(dir, 'Assets.xcassets')
		const icons = join(assets, 'AppIcon.appiconset')
		mkdirSync(icons, { recursive: true })
		run('sips', [
			'-s',
			'format',
			'png',
			'-z',
			'1024',
			'1024',
			icon,
			'--out',
			join(icons, 'icon.png')
		])
		writeFileSync(
			join(icons, 'Contents.json'),
			JSON.stringify({
				images: [
					{ filename: 'icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }
				],
				info: { author: 'xcode', version: 1 }
			})
		)
		app.resources.push(assets)
		app.settings.ASSETCATALOG_COMPILER_APPICON_NAME = 'AppIcon'
	}
	const xcode = writeProject(dir, plan.targets, plan.deploymentTarget)
	const installed = join(homedir(), 'Library/MobileDevice/Provisioning Profiles')
	mkdirSync(installed, { recursive: true })
	copyFileSync(resolve(profile), join(installed, sign.uuid + '.mobileprovision'))
	const archivePath = join(dir, 'PackX.xcarchive')
	const exportPath = join(dir, 'export')
	for (const path of [archivePath, exportPath]) rmSync(path, { recursive: true, force: true })
	process.send?.({ step: 2 })
	console.log(
		'[2/3] Xcode 本地构建',
		bundle,
		sign.method,
		'iOS ' + plan.deploymentTarget,
		'插件',
		plan.plugins.join(', ') || '无'
	)
	const env = { ...process.env }
	delete env.ELECTRON_RUN_AS_NODE
	run(
		'xcodebuild',
		[
			'-project',
			xcode,
			'-scheme',
			'PackX-Archive',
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
	run('ditto', ['-x', '-k', ipa[0], unpacked])
	const apps = readdirSync(join(unpacked, 'Payload')).filter((p) => p.endsWith('.app'))
	if (apps.length !== 1) throw new Error('IPA 主应用结构不正确')
	const binary = join(unpacked, 'Payload', apps[0])
	run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', binary])
	const info = JSON.parse(
		run('plutil', ['-convert', 'json', '-o', '-', join(binary, 'Info.plist')], capture)
	)
	const www = join(binary, 'uni-app-x/apps', manifest.id, 'www')
	if (
		info.CFBundleIdentifier !== bundle ||
		String(info.CFBundleVersion) !== String(manifest.version.code) ||
		info['uniapp-x']?.appid !== manifest.id ||
		['manifest.json', 'app-service.js', 'app-config.js', 'bytes'].some(
			(p) => !existsSync(join(www, p))
		)
	)
		throw new Error('IPA 的标识、版本或发行资源校验失败')
	const output = process.env.TAO_PACKX_OUTPUT || join(workspace, 'output')
	mkdirSync(output, { recursive: true })
	const file = join(output, [bundle, manifest.version.code, sign.method].join('-') + '.ipa')
	copyFileSync(ipa[0], file)
	process.send?.({ file })
	console.log('打包完成，用时 ' + ((Date.now() - begin) / 1000).toFixed(1) + ' 秒', file)
}
