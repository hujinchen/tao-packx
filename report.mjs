import { createHash, X509Certificate } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, posix, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { DOMParser } from '@xmldom/xmldom'
import AdmZip from 'adm-zip'
import plist from 'plist'
import { readIosProfile, signingInfo, verifyIosArchive } from './ios.mjs'
import { readPlist } from './ios/modules.mjs'
import { run, toolchain } from './platform.mjs'
import { digest } from './vapor-sdk.mjs'

const list = (items) => [...new Set(items)].sort()
const capture = { stdio: 'pipe' }
const xml = (text) => new DOMParser().parseFromString(text, 'application/xml')
const hash = (data) => createHash('sha256').update(data).digest('hex')
const iosVersion = (value) => value?.replace(/^(\d+)$/, '$1.0')

// 以实际权限为准，合并日志只补来源，不把绝对路径、被拒绝的声明写入报告。
export function permissionOrigins(permissions, declared, log) {
	const origins = new Map(permissions.map((name) => [name, new Set()]))
	let name
	for (const line of log.split(/\r?\n/)) {
		if (/^uses-permission(?:-sdk-23)?#/.test(line)) {
			name = line.split('#')[1]
			continue
		}
		const match = line.match(/^(ADDED|MERGED|IMPLIED) from (?:\[([^\]]+)\])?(.*)/)
		if (match) {
			if (!origins.has(name)) continue
			const [, kind, dep, path] = match
			const source = /[/\\]native[/\\]AndroidManifest\.xml/.test(path)
				? declared[name] || '主清单'
				: '项目清单'
			origins.get(name).add(dep || (kind === 'IMPLIED' ? '清单合并自动补充' : source))
		} else if (/^\S/.test(line) && !line.includes(' from ')) name = undefined
	}
	return Object.fromEntries(
		[...origins].map(([name, sources]) => [name, sources.size ? [...sources] : ['未定位']])
	)
}

function androidFacts(file, zip, evidence) {
	let { badging, xmltree, signature } = evidence
	if (!badging) {
		const { java, tools, aapt, aapt2 } = toolchain(
			resolve(process.env.TAO_PACKX_HOME || import.meta.dirname, '.local')
		)
		signature = run(
			java,
			['-jar', join(tools, 'lib/apksigner.jar'), 'verify', '--print-certs', file],
			capture
		)
		badging = run(aapt2, ['dump', 'badging', file], capture)
		xmltree = run(aapt, ['dump', 'xmltree', file, 'AndroidManifest.xml'], capture)
	}
	const attr = (key) => badging.match(new RegExp('\\b' + key + "[:=]'([^']+)'"))?.[1]
	const nodes = xmltree.split(/^\s*E: /m)
	const names = (tag) =>
		list(
			nodes
				.filter((node) => node.startsWith(tag + ' '))
				.map((node) => node.match(/android:name\([^)]+\)="([^"]+)"/)?.[1])
				.filter(Boolean)
		)
	const path = 'assets/data/dcloud_properties.xml'
	const doc = zip.getEntry(path) && xml(zip.readAsText(path))
	const registrations = (tag) =>
		list(
			[...(doc?.getElementsByTagName(tag) ?? [])].map(
				(node) =>
					(tag === 'module' ? node.parentNode.getAttribute('name') + '/' : '') +
					node.getAttribute('name')
			)
		)
	const plugins = zip.readAsText('assets/dcloud_uniplugins.json')
	const permissions = list(
		[...badging.matchAll(/^uses-permission[^:\r\n]*: name='([^']+)'/gm)].map((m) => m[1])
	)
	const icons = [...badging.matchAll(/^application-icon-\d+:'([^']+)'/gm)].map((m) => m[1])
	const facts = {
		certificate: signature
			.match(/Signer #1 certificate SHA-256 digest: ([\da-f]+)/i)?.[1]
			?.toLowerCase(),
		debugCertificate: /^Signer #1 certificate DN: .*\bCN=Android Debug(?:,|$)/im.test(
			signature
		),
		minSdk: attr('minSdkVersion') ?? attr('sdkVersion'),
		targetSdk: attr('targetSdkVersion'),
		compileSdk: attr('compileSdkVersion'),
		agp: zip
			.readAsText('META-INF/com/android/build/gradle/app-metadata.properties')
			.match(/androidGradlePluginVersion=([\d.]+)/)?.[1],
		launcher: badging.match(/^launchable-activity: name='([^']+)'/m)?.[1],
		debuggable: badging.includes('application-debuggable'),
		debugBase:
			names('service').includes('io.dcloud.debug.WebSocketService') ||
			nodes.some(
				(node) =>
					node.startsWith('meta-data ') &&
					node.includes('="DCLOUD_DEBUG"') &&
					/android:value\([^)]+\)=\(type 0x12\)0x(?:ffffffff|1)\b/i.test(node)
			),
		icon: icons.length > 0 && icons.every((path) => zip.getEntry(path)),
		permissions,
		permissionLimits: list(
			badging
				.split(/\r?\n/)
				.filter(
					(line) =>
						/^uses-permission/.test(line) &&
						!/^uses-permission: name='[^']+'$/.test(line)
				)
		),
		hardware: names('uses-feature'),
		activities: names('activity'),
		services: names('service'),
		providers: names('provider'),
		receivers: names('receiver'),
		features: registrations('feature'),
		submodules: registrations('module'),
		registeredServices: registrations('service'),
		plugins: plugins
			? list(
					JSON.parse(plugins).nativePlugins.flatMap((group) =>
						group.plugins.map((p) => p.name)
					)
				)
			: []
	}
	const result = {
		identifier: badging.match(/^package: name='([^']+)'/m)?.[1],
		code: attr('versionCode'),
		version: attr('versionName'),
		facts
	}
	if (evidence.build) {
		const log = join(evidence.build, 'outputs/logs/manifest-merger-release-report.txt')
		const text = existsSync(log) ? readFileSync(log, 'utf8') : ''
		result.permissionSources = permissionOrigins(
			permissions,
			evidence.native.permissionSources,
			text
		)
		result.excludedPermissions = evidence.native.excludedPermissions ?? []
		result.manifestDependencies = list(
			[...text.matchAll(/^MERGED from \[([^\]]+)\]/gm)].map((m) => m[1])
		)
		result.libraries = [
			...(evidence.native.sdkFiles ?? []),
			...evidence.native.libraries.map((path) => basename(path))
		]
	}
	return result
}

async function iosFacts(file, evidence, appid, vapor) {
	const temp = mkdtempSync(join(tmpdir(), 'packx-report-'))
	try {
		const app = evidence.binary || verifyIosArchive(file, join(temp, 'verify'))
		const info = readPlist(join(app, 'Info.plist'))
		const identifier = info.CFBundleIdentifier
		if (vapor && info['uniapp-x']?.appid !== appid)
			throw new Error('IPA 的 uniapp-x.appid 与资源不匹配')
		const prefix = join(temp, 'cert')
		const signed = plist.parse(
			run(
				'codesign',
				['-d', '--entitlements', '-', '--xml', '--extract-certificates=' + prefix, app],
				capture
			)
		)
		const cert = new X509Certificate(readFileSync(prefix + '0'))
		const profile = await readIosProfile(join(app, 'embedded.mobileprovision'))
		const sign = signingInfo(profile, identifier, cert.fingerprint.replaceAll(':', ''))
		if (
			signed['application-identifier'] !==
				profile.ApplicationIdentifierPrefix[0] + '.' + identifier ||
			(evidence.sign &&
				(sign.identity !== evidence.sign.identity || sign.method !== evidence.sign.method))
		)
			throw new Error('IPA 签名、分发类型或应用标识与描述文件不匹配')
		const bundle = join(app, 'Frameworks')
		const frameworks = existsSync(bundle)
			? readdirSync(bundle).filter((v) => v.endsWith('.framework'))
			: []
		const registered = info.dcloud_uniplugins ?? []
		const callbacks = (info.CFBundleURLTypes ?? []).filter((t) => t.CFBundleURLSchemes?.length)
		const privacyFiles = readdirSync(app, { recursive: true })
			.filter((path) => basename(path) === 'PrivacyInfo.xcprivacy')
			.sort()
		const privacy = privacyFiles.map((path) => readPlist(join(app, path)))
		const domains = signed['com.apple.developer.associated-domains'] ?? []
		const expectedDomains = evidence.domains ?? []
		if (expectedDomains.some((domain) => !domains.includes(domain)))
			throw new Error('IPA 签名缺少项目要求的 Associated Domains')
		if (
			vapor &&
			evidence.modules?.includes('uni-push') &&
			(!signed['aps-environment'] ||
				signed['aps-environment'] !== profile.Entitlements['aps-environment'])
		)
			throw new Error('IPA 推送环境缺失或与描述文件不匹配')
		const icon = info.CFBundleIcons?.CFBundlePrimaryIcon
		const facts = {
			certificate: cert.fingerprint256.replaceAll(':', '').toLowerCase(),
			distribution: sign.method,
			sdk: info.DTSDKName,
			xcodeBuild: info.DTXcodeBuild,
			minimumOS: iosVersion(info.MinimumOSVersion),
			abis: list(
				run('lipo', ['-archs', join(app, info.CFBundleExecutable)], capture)
					.trim()
					.split(/\s+/)
			),
			debugBase: info['uniapp-x']?.ipatype === 1,
			fileSharing: !!info.UIFileSharingEnabled,
			icon: !!(
				(icon?.CFBundleIconName && existsSync(join(app, 'Assets.car'))) ||
				(icon?.CFBundleIconFiles ?? info.CFBundleIconFiles ?? []).some((name) =>
					readdirSync(app).some((p) => p.startsWith(name) && p.endsWith('.png'))
				)
			),
			getTaskAllow: !!signed['get-task-allow'],
			entitlements: Object.keys(signed).sort(),
			associatedDomains: list(domains.map((domain) => hash(domain))),
			usageDescriptions: Object.keys(info)
				.filter((k) => k.endsWith('UsageDescription') && info[k]?.trim())
				.sort(),
			callbacks: list(callbacks.map((t) => t.CFBundleURLName).filter(Boolean)),
			callbackSchemes: list(
				callbacks.flatMap((t) => t.CFBundleURLSchemes.map((s) => hash(s)))
			),
			privacyFiles,
			tracking: privacy.some((p) => p.NSPrivacyTracking),
			accessedAPIs: list(
				privacy.flatMap((p) =>
					(p.NSPrivacyAccessedAPITypes ?? []).map((v) => v.NSPrivacyAccessedAPIType)
				)
			),
			collectedData: list(
				privacy.flatMap((p) =>
					(p.NSPrivacyCollectedDataTypes ?? []).map((v) => v.NSPrivacyCollectedDataType)
				)
			),
			univerify: !!(info.DCloudConfig?.univerify?.appid || info.geyan?.appid),
			plugins: list(registered.flatMap((group) => group.plugins.map((p) => p.name))),
			frameworks: frameworks
				.map(
					(name) =>
						name +
						'@' +
						(iosVersion(readPlist(join(bundle, name, 'Info.plist')).MinimumOSVersion) ??
							'?')
				)
				.sort()
		}
		const lock = evidence.dir && join(evidence.dir, 'Podfile.lock')
		const pods =
			lock && existsSync(lock)
				? [...readFileSync(lock, 'utf8').matchAll(/^  - ([\w./+-]+) \(([\w.+-]+)\)/gm)].map(
						(m) => m[1] + '@' + m[2]
					)
				: []
		return {
			identifier,
			code: String(info.CFBundleVersion),
			version: info.CFBundleShortVersionString,
			facts,
			pods,
			profileExpiration: profile.ExpirationDate,
			signing: sign.method
		}
	} finally {
		rmSync(temp, { recursive: true, force: true })
	}
}

export async function inspectPackage(file, evidence = {}) {
	const android = /\.apk$/i.test(file)
	if (!android && !/\.ipa$/i.test(file)) throw new Error('请选择 APK 或 IPA 文件')
	if (!android && process.platform !== 'darwin') throw new Error('检查 IPA 需要 macOS')
	const zip = new AdmZip(file)
	const entries = zip.getEntries().filter((e) => !e.isDirectory)
	const manifests = entries.filter((e) =>
		/^(?:assets|Payload\/[^/]+\.app\/(?:uni-app-x|Pandora))\/apps\/[^/]+\/www\/manifest\.json$/.test(
			e.entryName
		)
	)
	if (manifests.length !== 1) throw new Error('安装包应包含唯一的应用资源目录')
	const manifest = JSON.parse(zip.readAsText(manifests[0]))
	const platform = android ? 'android' : 'ios'
	const vapor = manifest['uni-app-x']?.vapor === true
	const root = manifests[0].entryName.split('/apps/')[0]
	const prefix = root + '/apps/' + manifest.id + '/www/'
	const { identifier, version, code, facts, ...build } = android
		? androidFacts(file, zip, evidence)
		: await iosFacts(file, evidence, manifest.id, vapor)
	const compiler = vapor
		? manifest['uni-app-x'].compilerVersion
		: manifest.plus?.['uni-app']?.compilerVersion
	const identity = {
		platform,
		type: vapor ? 'Vapor' : 'uni-app',
		appid: manifest.id,
		identifier,
		version,
		code,
		compiler
	}
	if (
		!Object.values(identity).every(Boolean) ||
		!facts.certificate ||
		manifests[0].entryName !== prefix + 'manifest.json' ||
		String(manifest.version?.code) !== code ||
		manifest.version.name !== version
	)
		throw new Error('安装包标识、版本、编译器、签名或资源目录不一致')
	// Vapor 云包会移除 distribute，无法据此判断原生模块是否存在。
	const modules = vapor ? manifest['app-' + platform]?.distribute?.modules : manifest.permissions
	facts.modules = modules ? Object.keys(modules).sort() : null
	const resources = Object.create(null),
		libraries = Object.create(null)
	for (const entry of entries) {
		const name = entry.entryName
		if (name.startsWith(prefix)) resources[name.slice(prefix.length)] = hash(entry.getData())
		if (android && /^lib\/[^/]+\/[^/]+\.so$/.test(name))
			libraries[name.slice(4)] = hash(entry.getData())
	}
	facts.resources = resources
	if (android) {
		facts.nativeLibraries = libraries
		facts.abis = list(Object.keys(libraries).map((name) => name.split('/')[0]))
		facts.compressedNativeLibraries = entries.filter(
			(e) =>
				e.entryName.startsWith('lib/') &&
				e.entryName.endsWith('.so') &&
				e.header.method !== 0
		).length
		if (vapor)
			facts.runtimeAssets = entries
				.map((e) => e.entryName)
				.filter((name) => name.startsWith('assets/uni-app-x-framework-vapor'))
				.sort()
	}
	if (vapor) {
		facts.bytecode = Object.keys(resources).filter((p) => p.startsWith('bytes/')).length
		if (!facts.bytecode) throw new Error('Vapor 包缺少字节码')
	} else {
		const control = android
			? 'assets/data/dcloud_control.xml'
			: [root + '/control.xml', posix.dirname(root) + '/control.xml'].find((p) =>
					zip.getEntry(p)
				)
		if (!control || !zip.getEntry(control)) throw new Error('缺少应用控制文件')
		const doc = xml(zip.readAsText(control))
		const elements = [...doc.getElementsByTagName('*')]
		if (!elements.some((e) => e.getAttribute('appid') === manifest.id))
			throw new Error('控制文件中的 AppID 与发行资源不一致')
		facts.debugBase ||= elements.some((e) =>
			['debug', 'syncDebug'].some((k) => e.getAttribute(k) === 'true')
		)
	}
	return { identity, sha256: await digest(file), bytes: statSync(file).size, facts, ...build }
}

export function comparePackages(local, cloud) {
	for (const [key, value] of Object.entries(local.identity))
		if (value !== cloud.identity[key]) throw new Error('无法配对，' + key + ' 不一致')
	const changes = {}
	for (const [key, a] of Object.entries(local.facts)) {
		const b = cloud.facts[key]
		if (isDeepStrictEqual(a, b)) continue
		const files = key === 'resources' || key === 'nativeLibraries'
		if (files || (Array.isArray(a) && Array.isArray(b))) {
			const x = new Set(files ? Object.keys(a) : a),
				y = new Set(files ? Object.keys(b) : b)
			changes[key] = {
				localOnly: [...x].filter((k) => !y.has(k)),
				cloudOnly: [...y].filter((k) => !x.has(k))
			}
			if (files) changes[key].changed = [...x].filter((k) => y.has(k) && a[k] !== b[k])
		} else changes[key] = { local: a, cloud: b }
	}
	return changes
}

export function releaseCheck(
	{ identity, facts, signing, skipped, defaultIcon, modules, unsupportedModules },
	previousCode
) {
	const blocks = [],
		warnings = []
	if (facts.debugBase || facts.debuggable) blocks.push('包含调试标记或调试服务')
	if (skipped?.length) blocks.push('风险包已跳过插件，不能发布')
	if (unsupportedModules?.length)
		warnings.push('本地未接入项目声明的模块 ' + unsupportedModules.join('、'))
	if (!facts.icon) blocks.push('安装包缺少应用图标')
	else if (defaultIcon) warnings.push('请替换默认图标')
	if (previousCode != null && Number(identity.code) <= Number(previousCode))
		blocks.push('版本码没有高于上次发布版本')
	if (identity.platform === 'android') {
		if (signing === 'test' || facts.debugCertificate) blocks.push('使用 Android 测试签名')
		for (const p of facts.permissions)
			if (
				/^android\.permission\.(?:QUERY_ALL_PACKAGES|MANAGE_EXTERNAL_STORAGE|REQUEST_INSTALL_PACKAGES|INSTALL_PACKAGES|READ_PHONE_STATE|MODIFY_PHONE_STATE|READ_LOGS|WRITE_SETTINGS|SYSTEM_ALERT_WINDOW|ACCESS_BACKGROUND_LOCATION|READ_SMS|READ_CALL_LOG)$/.test(
					p
				)
			)
				warnings.push('请核实权限用途 ' + p)
	} else {
		if (signing !== 'app-store-connect' || facts.getTaskAllow)
			blocks.push('签名不适合 App Store 分发')
		if (facts.fileSharing) warnings.push('已开启文件共享，请核实用途')
		if (facts.tracking && !facts.usageDescriptions.includes('NSUserTrackingUsageDescription'))
			warnings.push('隐私清单声明了跟踪，请核实 NSUserTrackingUsageDescription')
		if (!facts.privacyFiles.includes('PrivacyInfo.xcprivacy'))
			warnings.push('主应用缺少 PrivacyInfo.xcprivacy，请核对隐私声明')
		const enabled = facts.modules ?? modules ?? []
		for (const [key, requiredBy] of [
			[
				'NSCameraUsageDescription',
				[
					'Camera',
					'Barcode',
					'FacialRecognitionVerify',
					'uni-facialVerify',
					'uni-facialRecognitionVerify',
					'uni-camera',
					'uni-media',
					'uni-scanCode',
					'uni-barcode-scanning'
				]
			],
			['NSUserNotificationsUsageDescription', ['uni-push']],
			['NSMicrophoneUsageDescription', ['Record', 'uni-recorder', 'uni-media']],
			['NSPhotoLibraryUsageDescription', ['uni-media']],
			['NSPhotoLibraryAddUsageDescription', ['uni-media']],
			[
				'NSLocationWhenInUseUsageDescription',
				['Geolocation', 'uni-location', 'uni-getLocation', 'uni-chooseLocation']
			]
		])
			if (
				requiredBy.some((m) => enabled.includes(m)) &&
				!facts.usageDescriptions.includes(key)
			)
				blocks.push('缺少 ' + key)
	}
	return { status: blocks.length ? '阻断' : warnings.length ? '提醒' : '通过', blocks, warnings }
}
