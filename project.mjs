import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parse } from 'jsonc-parser'

export const sdkVersion = '5.38.2026112503-alpha'
export const runtimeVersion = (version) => version.split('.').slice(0, 2).join('.')

export function uniPushConfig(plus, platform, local) {
	const push = plus.distribute?.sdkConfigs?.push ?? {}
	const values = {}
	const title = '普通 uni-app ' + (platform === 'ios' ? 'iOS' : 'Android') + ' UniPush'
	const cfg = push.unipush ?? {}
	if (
		Object.keys(push).some((key) => key !== 'unipush') ||
		(cfg.__platform__ && !cfg.__platform__.includes(platform))
	)
		throw new Error(
			title + ' 请检查推送服务及 __platform__，独立 FCM 仅用于 Android 且不能与 UniPush 混用'
		)
	for (const key of ['appid', 'appkey', 'appsecret']) {
		const value = cfg[key] || local[key]
		if (typeof value !== 'string' || !value.trim())
			throw new Error(
				title +
					' 缺少 ' +
					key +
					'，请填写 sdkConfigs.push.unipush 或 ' +
					(platform === 'ios'
						? 'Info.plist 的 getui'
						: 'manifestPlaceholders.json 的 plus.unipush.' + key)
			)
		values[key] = value.trim()
	}
	return values
}

export function projectManifest(dir) {
	const errors = []
	const data = parse(
		readFileSync(join(dir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''),
		errors,
		{
			allowTrailingComma: true
		}
	)
	if (!data || errors.length) throw new Error('请检查项目 manifest.json 格式')
	return data
}

const androidSizes = ['xxxhdpi', 'xxhdpi', 'xhdpi', 'hdpi', 'mdpi']

// manifest 键、Xcode 设备类型、点数、倍率。预览和补图优先使用大尺寸应用图标。
export const iosIconSlots = [
	['appstore', 'ios-marketing', 1024, 1],
	['iphone.app@3x', 'iphone', 60, 3],
	['ipad.proapp@2x', 'ipad', 83.5, 2],
	['ipad.app@2x', 'ipad', 76, 2],
	['iphone.app@2x', 'iphone', 60, 2],
	['ipad.app', 'ipad', 76, 1],
	['iphone.notification@2x', 'iphone', 20, 2],
	['iphone.notification@3x', 'iphone', 20, 3],
	['iphone.settings@2x', 'iphone', 29, 2],
	['iphone.settings@3x', 'iphone', 29, 3],
	['iphone.spotlight@2x', 'iphone', 40, 2],
	['iphone.spotlight@3x', 'iphone', 40, 3],
	['ipad.notification', 'ipad', 20, 1],
	['ipad.notification@2x', 'ipad', 20, 2],
	['ipad.settings', 'ipad', 29, 1],
	['ipad.settings@2x', 'ipad', 29, 2],
	['ipad.spotlight', 'ipad', 40, 1],
	['ipad.spotlight@2x', 'ipad', 40, 2]
]

function readIcons(dir, keys, platform, shared) {
	const files = {}
	let preview
	const missing = new Set()
	for (const key of keys) {
		const [device, name] = key.split('.')
		for (const group of [platform, shared]) {
			const path = name ? group?.[device]?.[name] : group?.[device]
			if (typeof path !== 'string' || !path.trim()) continue
			const file = resolve(dir, path.trim())
			if (
				/\.(png|jpe?g)$/i.test(file) &&
				statSync(file, { throwIfNoEntry: false })?.isFile()
			) {
				files[key] = file
				if (!name || name.startsWith('app') || name === 'proapp@2x') preview ??= file
				break
			}
			missing.add(path)
		}
	}
	return { files, preview, missing: [...missing] }
}

export function projectInfo(dir, data = projectManifest(dir)) {
	const uniAppX =
		!!(data['uni-app-x'] || (!data['app-plus'] && (data['app-android'] || data['app-ios']))) ||
		existsSync(join(dir, 'App.uvue'))
	const x = data['uni-app-x']
	const vaporIssue =
		x?.vapor === false
			? '当前工具仅支持 Vapor 字节码，请在 manifest.json 中启用 uni-app-x.vapor。'
			: x?.['vapor-render-target'] === 'nativecode'
				? '当前工具仅支持 Vapor 字节码，请将 vapor-render-target 改为 bytecode。'
				: ''
	const legacy = data['app-plus']?.distribute
	const ios = uniAppX ? data['app-ios']?.distribute : legacy?.ios
	const shared = uniAppX ? data.app?.distribute?.icons : legacy?.icons
	const id = data?.appid?.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase()
	return {
		name: data?.name,
		version: data?.versionName,
		projectType: uniAppX ? 'uni-app-x' : 'uni-app',
		vapor: x?.vapor === true && !vaporIssue,
		vaporIssue,
		packageName: id ? 'dev.taopackx.app' + id : '',
		bundle: ios?.bundleId || ios?.bundleid || '',
		icons: {
			android: readIcons(
				dir,
				androidSizes,
				uniAppX && data['app-android']?.distribute?.icons,
				shared?.android
			),
			ios: readIcons(
				dir,
				iosIconSlots.map(([key]) => key),
				uniAppX && ios?.icons,
				shared?.ios
			)
		},
		tao: data?.appid === '__UNI__A944F1E' && existsSync(join(dir, 'static/image/tao-logo.png'))
	}
}

export function validatePackage(name) {
	if (!/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(name ?? '')) {
		throw new Error('请用 --package 指定 Android 包名，例如 dev.taopackx.demo')
	}
}

export function validateAndroidVersion(code) {
	if (typeof code === 'string' && /^[1-9]\d*$/.test(code)) code = Number(code)
	if (!Number.isInteger(code) || code < 1 || code > 2147483647)
		throw new Error('Android versionCode 必须是 1 到 2147483647 的整数')
}

function checkVersion(source, exported) {
	if (
		(source.versionCode != null &&
			String(source.versionCode) !== String(exported.version?.code)) ||
		(source.versionName && source.versionName !== exported.version?.name)
	)
		throw new Error('导出资源版本号与源项目不一致，请重新导出')
}

const requiredFiles = ['manifest.json', 'app-service.js', 'app-config.js']

export function vaporAd(source, platform, exported = {}, plistUnionId) {
	const ids = []
	for (const manifest of [source, exported]) {
		for (const scope of ['app', 'app-' + platform]) {
			const modules = manifest[scope]?.distribute?.modules ?? {}
			for (const name of Object.keys(modules)) {
				if (!/^uni-ad(?:-|$)/.test(name)) continue
				const value = modules[name]
				if (
					['uni-ad', 'uni-ad-dom2'].includes(name) &&
					value &&
					typeof value === 'object' &&
					!Array.isArray(value) &&
					Object.keys(value).length === 0 &&
					!manifest.app?.adid &&
					!plistUnionId
				)
					continue
				if (
					!['uni-ad', 'uni-ad-dom2'].includes(name) ||
					!value ||
					typeof value !== 'object' ||
					Array.isArray(value) ||
					Object.keys(value).some((key) => key !== 'unionid')
				)
					throw new Error(
						'Vapor uni-ad 仅支持基础广告和 unionid 配置，暂不支持渠道 ' + name
					)
				ids.push(value.unionid)
			}
		}
	}
	if (!ids.length) return
	ids.push(source.app?.adid, exported.app?.adid, plistUnionId)
	const unique = new Set()
	for (const id of ids) {
		if (id == null) continue
		if (typeof id !== 'string') throw new Error('uni-ad 联盟 ID 必须是字符串')
		if (id.trim()) unique.add(id.trim())
	}
	if (unique.size > 1) throw new Error('uni-ad 联盟 ID 配置不一致')
	const [unionid] = unique
	if (!unionid) throw new Error('uni-ad 缺少联盟 ID，请在 manifest.json 的 uni-ad.unionid 中填写')
	return { unionid, channel: exported.app?.channel ?? source.app?.channel }
}

// distribute 只用于原生构建，不能把服务参数、签名配置等随 www 分发。
export function vaporRuntimeManifest(manifest, ad) {
	const runtime = structuredClone(manifest)
	for (const key of ['app', 'app-android', 'app-ios']) delete runtime[key]?.distribute
	if (ad) {
		runtime.app ??= {}
		runtime.app.adid = ad.unionid
		if (ad.channel != null) runtime.app.channel = ad.channel
	}
	return JSON.stringify(runtime)
}

export function verifyVaporResources(www) {
	const missing = requiredFiles.filter(
		(name) => !statSync(join(www, name), { throwIfNoEntry: false })?.isFile()
	)
	const bytes = join(www, 'bytes')
	if (
		!statSync(bytes, { throwIfNoEntry: false })?.isDirectory() ||
		!readdirSync(bytes, { recursive: true, withFileTypes: true }).some(
			(entry) => entry.isFile() && !entry.name.startsWith('.')
		)
	)
		missing.push('bytes/ 字节码文件')
	if (missing.length) throw new Error('Vapor 资源缺少 ' + missing.join('、') + '，请重新导出')
}

export function readExport(
	project,
	start,
	platform = 'android',
	source = projectManifest(project),
	version = sdkVersion
) {
	const label = platform === 'ios' ? 'iOS' : 'Android'
	const dir = join(project, 'unpackage/resources/app-' + platform)
	if (!existsSync(dir)) throw new Error('开发工具没有导出 ' + label + ' 资源')
	const candidates = readdirSync(dir).filter((name) => {
		const file = join(dir, name, 'www/manifest.json')
		return existsSync(file) && statSync(file).mtimeMs >= start
	})
	if (candidates.length !== 1) throw new Error('未找到本次唯一的发行资源，已停止，避免使用旧包。')
	const resources = join(dir, candidates[0])
	const www = join(resources, 'www')
	const m = JSON.parse(readFileSync(join(www, 'manifest.json'), 'utf8'))
	if (m.id !== candidates[0] || m.id !== source.appid || !/^[\w.-]+$/.test(m.id))
		throw new Error('导出的 AppID 与源项目或资源目录不一致')
	checkVersion(source, m)
	const x = m['uni-app-x']
	if (
		x?.vapor !== true ||
		x['vapor-render-target'] === 'nativecode' ||
		x.compilerVersion !== runtimeVersion(version)
	)
		throw new Error(
			'请使用 ' +
				version +
				' 重新导出 ' +
				label +
				' Vapor 字节码，当前编译器版本为 ' +
				(x?.compilerVersion || '未知')
		)
	verifyVaporResources(www)
	return { resources, manifest: m }
}

export function readUniAppExport(project, start, sourceManifest, version = sdkVersion) {
	const id = sourceManifest?.appid
	if (!/^[\w-][\w.-]*$/.test(id ?? ''))
		throw new Error('普通 uni-app manifest.json 缺少有效 AppID')
	const resourcesRoot = join(project, 'unpackage/resources')
	if (!existsSync(resourcesRoot)) throw new Error('HBuilderX 没有导出普通 uni-app 发行资源')
	const resources = join(resourcesRoot, id)
	const www = join(resources, 'www')
	const file = join(www, 'manifest.json')
	if (!existsSync(file) || statSync(file).mtimeMs < start)
		throw new Error('未找到本次普通 uni-app 发行资源，已停止，避免使用旧包。')
	const manifest = JSON.parse(readFileSync(file, 'utf8'))
	if (
		manifest.id !== id ||
		!existsSync(join(www, 'app-service.js')) ||
		!existsSync(join(www, 'app-config.js'))
	)
		throw new Error('普通 uni-app 导出资源与项目 AppID 不一致或缺少运行入口')
	checkVersion(sourceManifest, manifest)
	if (manifest['uni-app-x']) throw new Error('导出的资源类型为 uni-app x，请检查所选项目')
	const compiler = manifest.plus?.['uni-app']?.compilerVersion
	if (compiler !== runtimeVersion(version))
		throw new Error(
			'普通 uni-app 导出资源的编译器版本 ' +
				(compiler || '未知') +
				' 与 HBuilderX ' +
				version +
				' 不匹配'
		)
	return { resources, manifest }
}

export function sdkDirectory(workspace, target, version) {
	return resolve(
		workspace,
		'.local/uniapp-sdk',
		target,
		version,
		...(target === 'ios' ? ['SDK'] : [])
	)
}

export function uniAppSdk(path, target, version) {
	if (!path) throw new Error('请选择普通 uni-app ' + target + ' 离线 SDK 解压目录（--sdk）')
	const root = resolve(path)
	const files =
		target === 'ios'
			? ['SDK', 'HBuilder-Hello/Podfile', 'uniapp.podspec']
			: [
					'SDK/libs/lib.5plus.base-release.aar',
					'SDK/libs/uniapp-v8-release.aar',
					'SDK/assets/data/dcloud_control.xml',
					'SDK/assets/data/dcloud_properties.xml'
				]
	const missing = files.filter((name) => !existsSync(join(root, name)))
	if (missing.length) {
		const error = new Error(
			'普通 uni-app ' +
				target +
				' 离线 SDK 缺少 ' +
				missing.join('、') +
				'，请选择完整解压目录（--sdk）或解压到 ' +
				root
		)
		if (target === 'android')
			error.sdkHint =
				missing.length === files.length
					? '请将解压后的内容放入所选目录，打开该目录应直接看到 SDK 文件夹。'
					: '离线 SDK 文件不完整，请重新解压。'
		throw error
	}
	const readme = readdirSync(root).find((name) => /^readme\.(txt|md)$/i.test(name))
	const metadata = readme ? readFileSync(join(root, readme), 'utf8') : ''
	const build = /\d+\.\d+\.\d{10}(?:-alpha)?/i
	const archive = basename(root).match(/^Android-SDK@(\d+\.\d+)\.\d+_(\d{8})$/i)
	// 5.42 Alpha 的传统 Android SDK 使用发布日命名，比配套编译器晚一天。
	const alpha542 = target === 'android' && basename(root) === 'Android-SDK@5.42.82709_20261231'
	const detected =
		metadata.match(build)?.[0] ??
		(alpha542 ? '5.42.2026123009-alpha' : undefined) ??
		basename(root).match(build)?.[0] ??
		basename(dirname(root)).match(build)?.[0] ??
		(archive && version.startsWith(archive[1] + '.' + archive[2]) && version)
	if (!detected)
		throw new Error(
			'无法识别离线 SDK 版本，请保留官方 Readme，或在解压目录名中标注完整版本号 ' + version
		)
	if (detected.toLowerCase() !== version)
		throw new Error('离线 SDK ' + detected + ' 与 HBuilderX ' + version + ' 不匹配')
	return root
}

export function verifyAndroidSettings(badging, { minSdk, targetSdk, abis }) {
	const min = badging.match(/^(?:minSdkVersion|sdkVersion):'(\d+)'/m)?.[1]
	const target = badging.match(/^targetSdkVersion:'(\d+)'/m)?.[1]
	if (Number(min) !== minSdk || Number(target) !== targetSdk)
		throw new Error(
			`APK 的 minSdkVersion/targetSdkVersion 为 ${min ?? '?'}/${target ?? '?'}，预期 ${minSdk}/${targetSdk}`
		)
	const actual =
		badging
			.match(/^native-code:(.*)$/m)?.[1]
			.trim()
			.replaceAll("'", '')
			.split(/\s+/) ?? []
	if (actual.length !== abis.length || abis.some((abi) => !actual.includes(abi)))
		throw new Error(`APK 的 ABI 为 ${actual.join(', ')}，预期 ${abis.join(', ')}`)
}

export function verifyApk(badging, entries, manifest, packageName, native = {}) {
	const paths = entries.split(/\r?\n/)
	const files = new Set(paths)
	const base = 'assets/apps/' + manifest.id + '/www/'
	const abis = native.abis ??
		manifest['app-android'].distribute.abiFilters ?? ['arm64-v8a', 'armeabi-v7a']
	if (
		!badging.includes(
			"package: name='" +
				packageName +
				"' versionCode='" +
				manifest.version.code +
				"' versionName='" +
				manifest.version.name +
				"'"
		) ||
		!badging.includes("launchable-activity: name='io.dcloud.uniappxv.UniAppActivity'") ||
		badging.includes('application-debuggable') ||
		(!native.phoneState && badging.includes("name='android.permission.READ_PHONE_STATE'")) ||
		native.soFiles?.some((path) => !files.has('lib/' + path)) ||
		requiredFiles.some((name) => !files.has(base + name)) ||
		!paths.some(
			(path) =>
				path.startsWith(base + 'bytes/') &&
				!path.endsWith('/') &&
				!basename(path).startsWith('.')
		) ||
		abis.some((abi) => !files.has('lib/' + abi + '/libuniappx.so'))
	) {
		throw new Error('APK 校验失败，请检查包名、版本、启动页、发行资源与 ABI。')
	}
}

export function debugBasePath(project, platform, projectType) {
	const name =
		platform === 'ios'
			? 'iOS_debug.ipa'
			: projectType === 'uni-app'
				? 'android_debug.apk'
				: 'android_debug_vapor.apk'
	return join(project, 'unpackage/debug', name)
}

export function verifyDebugBase(xmltree, classic, debugBase) {
	const nodes = xmltree.split(/^\s*E: /m)
	const service = nodes.some(
		(node) =>
			node.startsWith('service ') && node.includes('="io.dcloud.debug.WebSocketService"')
	)
	const flag = nodes.find(
		(node) => node.startsWith('meta-data ') && node.includes('="DCLOUD_DEBUG"')
	)
	const enabled = /android:value\([^)]*\)=\(type 0x12\)0x(?:ffffffff|1)\b/i.test(flag)
	if (service !== debugBase || enabled !== (!classic && debugBase))
		throw new Error('APK 的 DCloud 调试服务或 DCLOUD_DEBUG 与打包类型不符')
}
