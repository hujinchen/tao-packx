import {
	existsSync,
	readFileSync,
	readdirSync,
	mkdirSync,
	writeFileSync,
	copyFileSync
} from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import AdmZip from 'adm-zip'
import { parse } from 'jsonc-parser'
import { resolveModules } from './modules.mjs'
import { vaporAd, vaporRuntimeManifest } from './project.mjs'

const android = 'http://schemas.android.com/apk/res/android'
const tools = 'http://schemas.android.com/tools'
const phone = 'android.permission.READ_PHONE_STATE'
export const files = (dir) =>
	existsSync(dir)
		? readdirSync(dir, { recursive: true, withFileTypes: true })
				.filter((f) => f.isFile())
				.map((f) => join(f.parentPath, f.name))
		: []

export function readConfig(path) {
	if (!existsSync(path)) return {}
	const errors = []
	const data = parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''), errors, {
		allowTrailingComma: true
	})
	if (errors.length || !data || typeof data !== 'object' || Array.isArray(data))
		throw new Error(path + ' 格式错误')
	return data
}

// 只解析依赖声明，绝不将 config.json 中的源码拼进 Gradle 脚本。
export function coordinate(entry, id) {
	const value =
		typeof entry === 'string'
			? entry
			: entry?.source
					?.trim()
					.match(/^(?:implementation|api)\s*(?:\(\s*)?['"]([^'"]+)['"]\s*\)?\s*;?$/)?.[1]
	if (!/^[\w.-]+:[\w.-]+:[\w.+-]+(?::[\w.-]+)?(?:@(?:aar|jar))?$/.test(value))
		throw new Error(id + ' config.json 不支持的 Maven 依赖 ' + JSON.stringify(entry))
	return value
}

export function addMavenRepository(repositories, repo, id) {
	if (['google()', 'mavenCentral()'].includes(repo)) return
	const url =
		String(repo).match(
			/^maven\s*\{\s*url\s*=?\s*(?:uri\(\s*)?['"]([^'"]+)['"]\s*\)?\s*;?\s*\}$/
		)?.[1] ?? repo
	if (!/^https:\/\/[^\s'"{}]+$/.test(url))
		throw new Error(id + ' 仅支持 HTTPS Maven 仓库 ' + repo)
	repositories.add(url)
}

function xml(source, path) {
	const doc = new DOMParser({
		onError: (_, msg) => {
			throw new Error(path + ' ' + msg)
		}
	}).parseFromString(source, 'application/xml')
	if (doc.documentElement.tagName !== 'manifest') throw new Error(path + ' 根节点必须是 manifest')
	return doc
}
function declaresPhone(doc) {
	return [...doc.getElementsByTagName('uses-permission')].some(
		(e) =>
			e.getAttributeNS(android, 'name') === phone &&
			e.getAttributeNS(tools, 'node') !== 'remove'
	)
}

export function manifestPermissions(main, sources = {}) {
	const app = main.getElementsByTagName('application')[0]
	const declarations = new Map()
	function permissions(list = [], origin = 'manifest.json', override = false) {
		for (const item of list) {
			const value = item.trim()
			const tag = value.startsWith('<')
				? xml(
						'<manifest xmlns:android="' +
							android +
							'" xmlns:tools="' +
							tools +
							'">' +
							value +
							'</manifest>',
						'permissions'
					).documentElement.firstChild
				: main.createElement('uses-permission')
			if (!value.startsWith('<')) tag.setAttributeNS(android, 'android:name', value)
			const name = tag.getAttributeNS(android, 'name')
			if (
				!name ||
				![
					'uses-permission',
					'uses-permission-sdk-23',
					'uses-feature',
					'permission'
				].includes(tag.tagName)
			)
				throw new Error('无效的 Android 权限声明 ' + item)
			const key = tag.tagName + ':' + name
			const previous = declarations.get(key)
			if (previous && !override) continue
			if (previous) main.documentElement.removeChild(previous)
			const node = main.importNode(tag, true)
			main.documentElement.insertBefore(node, app)
			declarations.set(key, node)
			if (tag.tagName.startsWith('uses-permission')) sources[name] = origin
		}
	}
	return permissions
}

function apiLevel(value, field) {
	if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value)
	if (!Number.isInteger(value) || value < 1 || value > 36)
		throw new Error(field + ' 必须是 1 到 36 的整数')
	return value
}

function minimumSdk(value, id, targetSdk) {
	const min = apiLevel(value, id + ' minSdkVersion')
	if (min > targetSdk)
		throw new Error(`${id} 要求的 minSdkVersion ${min} 超过 targetSdkVersion ${targetSdk}`)
	return min
}

const androidAbis = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86']

export function androidSettings(config = {}, defaults = {}) {
	const targetSdk = apiLevel(
		config.targetSdkVersion ?? defaults.targetSdkVersion ?? 36,
		'manifest.json targetSdkVersion'
	)
	const filters = config.abiFilters ?? defaults.abiFilters ?? []
	if (!Array.isArray(filters) || filters.some((abi) => !androidAbis.includes(abi)))
		throw new Error('manifest.json abiFilters 应为数组，可选值为 ' + androidAbis.join(', '))
	return {
		targetSdk,
		minSdk: minimumSdk(
			config.minSdkVersion ?? defaults.minSdkVersion ?? 21,
			'manifest.json',
			targetSdk
		),
		abis: filters.length ? [...new Set(filters)] : ['arm64-v8a', 'armeabi-v7a'],
		explicitMinSdk: config.minSdkVersion != null,
		explicitAbis: !!config.abiFilters?.length
	}
}

export function applyAndroidRequirements(plan, { minSdkVersion, abis }, id) {
	if (minSdkVersion != null) {
		const min = minimumSdk(minSdkVersion, id, plan.targetSdk)
		if (plan.explicitMinSdk && min > plan.minSdk)
			throw new Error(
				`${id} 要求的 minSdkVersion ${min} 高于 manifest.json 中的 ${plan.minSdk}`
			)
		plan.minSdk = Math.max(plan.minSdk, min)
	}
	if (abis == null) return
	if (!Array.isArray(abis)) throw new Error(id + ' config.json abis 应为数组')
	if (!abis.length) return
	const selected = plan.abis.filter((abi) => abis.includes(abi))
	if (plan.explicitAbis && selected.length !== plan.abis.length) {
		const missing = plan.abis.filter((abi) => !abis.includes(abi))
		throw new Error(id + ' 不支持 manifest.json 的 abiFilters 中的 ' + missing.join(', '))
	}
	if (!selected.length)
		throw new Error(id + ' 与项目或其他插件没有共同 ABI，支持 ' + abis.join(', '))
	plan.abis = selected
}

const pushChannels = {
	hms: ['com.getui.opt:hwp:3.1.2', 'com.huawei.hms:push:6.11.0.300'],
	xiaomi: ['com.getui.opt:xmp:3.3.1'],
	meizu: ['com.getui.opt:mzp:3.2.3'],
	oppo: [
		'com.assist-v3:oppo:3.4.0',
		'com.google.code.gson:gson:2.6.2',
		'commons-codec:commons-codec:1.6',
		'androidx.annotation:annotation:1.1.0'
	],
	vivo: ['com.assist-v3:vivo:3.1.2'],
	honor: ['com.getui.opt:honor:3.6.0', 'com.hihonor.mcs:push:7.0.61.303'],
	fcm: [
		'com.getui:sdk-for-gj:4.4.3.17',
		'com.getui.opt:fcm:3.1.2',
		'com.google.firebase:firebase-messaging:23.2.1'
	]
}

// 传统离线 SDK 的国内个推版本与 Vapor 不同，三个厂商适配库也要配套。
const classicChannels = {
	...pushChannels,
	hms: ['com.getui.opt:hwp:3.1.1', 'com.huawei.hms:push:6.11.0.300'],
	oppo: ['com.assist-v3:oppo:3.3.0', ...pushChannels.oppo.slice(1)],
	vivo: ['com.assist-v3:vivo:3.1.1']
}

export function applyPushChannels(project, push, plan, packageName, classic = false) {
	const channels = Object.keys(push).filter((key) => key !== 'appid')
	if (channels.includes('gp') || channels.includes('fcm')) {
		if (channels.some((key) => !['gp', 'fcm'].includes(key)))
			throw new Error('FCM 与国内推送通道不能同时启用')
		plan.fcm = true
	}
	for (const name of channels) {
		if (name === 'mainland' || (name === 'gp' && push.fcm)) continue
		const channel = name === 'gp' ? 'fcm' : name
		if (!Object.hasOwn(pushChannels, channel)) throw new Error('未知 uni-push 通道 ' + name)
		if (plan.standaloneFcm) plan.maven.push('com.google.firebase:firebase-messaging:23.2.1')
		else plan.maven.push(...(classic ? classicChannels : pushChannels)[channel])
		if (channel === 'fcm') continue
		if (channel === 'honor') plan.repositories.push('https://developer.hihonor.com/repo/')
		if (channel === 'hms') {
			plan.repositories.push('https://developer.huawei.com/repo/')
			plan.hms = true
		}
		const fields =
			channel === 'oppo'
				? ['KEY', 'SECRET']
				: ['honor', 'hms'].includes(channel)
					? ['ID']
					: ['ID', 'KEY']
		for (const field of fields) {
			const key = (channel === 'hms' ? 'HUAWEI' : channel.toUpperCase()) + '_APP_' + field
			const value = push[name]?.['app' + field.toLowerCase()] || plan.placeholders[key]
			if (typeof value !== 'string' || !value.trim())
				throw new Error('uni-push.' + name + ' 缺少 ' + key)
			plan.placeholders[key] = value.trim()
		}
	}
	if (plan.hms || plan.fcm) {
		const file = plan.hms ? 'agconnect-services.json' : 'google-services.json'
		const path = join(project, 'nativeResources/android', file)
		if (!existsSync(path))
			throw new Error(
				(plan.fcm ? 'FCM' : '华为推送') + ' 缺少 nativeResources/android/' + file
			)
		if (packageName) {
			const data = readConfig(path)
			if (
				plan.fcm &&
				!data.client?.some(
					(c) => c.client_info?.android_client_info?.package_name === packageName
				)
			)
				throw new Error(file + ' 中没有匹配 Android 包名 ' + packageName + ' 的客户端')
			if (plan.hms) {
				const app =
					data.appInfos?.find((c) => c.package_name === packageName) ?? data.client
				if (
					app?.package_name !== packageName ||
					String(app.app_id) !== plan.placeholders.HUAWEI_APP_ID
				)
					throw new Error(file + ' 与 Android 包名或 HUAWEI_APP_ID 不匹配')
			}
		}
		plan.pushConfig = file
	}
}

export function copyPushConfig(project, dir, plan, template) {
	if (!plan.pushConfig) return
	const appDir = join(dir, plan.fcm ? 'fcm' : 'hms')
	mkdirSync(appDir, { recursive: true })
	copyFileSync(
		join(project, 'nativeResources/android', plan.pushConfig),
		join(appDir, plan.pushConfig)
	)
	copyFileSync(
		join(import.meta.dirname, template, 'app/build.gradle'),
		join(appDir, 'build.gradle')
	)
}

export function vaporAndroidPlan(project, source, exported, availableSdkFiles, packageName) {
	const config = (exported ?? source)['app-android']?.distribute ?? {}
	const settings = { ...source.app?.distribute?.android, ...source['app-android']?.distribute }
	const ad = vaporAd(source, 'android', exported)
	const modules = { ...config.modules }
	if (modules['uni-push']) modules['uni-push'] = { ...modules['uni-push'] }
	for (const name of Object.keys(modules)) {
		if (!name.startsWith('uni-push-')) continue
		const channel = name.slice(9)
		modules['uni-push'] ??= {}
		modules['uni-push'][channel] ??= modules[name]
		delete modules[name]
	}
	if (ad) {
		delete modules['uni-ad-dom2']
		modules['uni-ad'] ??= {}
	} else {
		delete modules['uni-ad']
		delete modules['uni-ad-dom2']
	}
	const plan = {
		...androidSettings(settings, { ...config, minSdkVersion: config.minSdkVersion ?? 23 }),
		...resolveModules(modules, availableSdkFiles),
		modules: Object.keys(modules).sort(),
		ad,
		repositories: []
	}
	const placeholders = readConfig(
		join(project, 'nativeResources/android/manifestPlaceholders.json')
	)
	plan.placeholders = { ...placeholders, ...plan.placeholders }
	const verify = modules['uni-verify']
	const push = modules['uni-push']
	if (verify || push)
		plan.repositories.push('https://mvn.getui.com/nexus/content/repositories/releases')
	if (verify) {
		const id = verify.appid || placeholders.GY_APP_ID || (!push && placeholders.GETUI_APPID)
		if (typeof id !== 'string' || !id.trim())
			throw new Error('一键登录缺少 uni-verify.appid 或 GY_APP_ID')
		plan.placeholders.GY_APP_ID = id
		plan.placeholders.GETUI_APPID = id
	}
	if (push) {
		const id =
			push.appid ||
			placeholders.PUSH_APPID ||
			placeholders.GETUI_APPID ||
			placeholders.GETUI_APP_ID
		if (typeof id !== 'string' || !id.trim())
			throw new Error(
				'uni-push 缺少个推 AppID，请在 nativeResources/android/manifestPlaceholders.json 设置 PUSH_APPID'
			)
		applyPushChannels(project, push, plan, packageName)
		Object.assign(plan.placeholders, {
			GETUI_APPID: id,
			GETUI_APP_ID: id,
			PUSH_APPID: id,
			dcloud_unipush_auto_notification:
				placeholders.dcloud_unipush_auto_notification ?? 'false'
		})
	}
	// 海外推送 SDK 不含个验所用的 GTC 类。
	if (verify || (push && !plan.fcm)) plan.maven.push('com.getui:gtc-dcloud:3.2.16.7')
	return plan
}

export function prepareNative(
	project,
	resources,
	manifest,
	dir,
	debugBase = false,
	source,
	sdkRoot
) {
	const config = manifest['app-android'].distribute
	const availableSdkFiles = sdkRoot && new Set(readdirSync(join(sdkRoot, 'SDK/libs')))
	const plan = vaporAndroidPlan(project, source ?? manifest, manifest, availableSdkFiles)
	if (debugBase) {
		plan.metadata.DCLOUD_DEBUG = 'true'
		plan.sdkFiles.push('debug-server-release.aar')
		plan.maven.push(
			'net.lingala.zip4j:zip4j:2.11.5',
			'com.squareup.leakcanary:leakcanary-android:2.14'
		)
	}
	const root = join(dirname(resources), 'uni_modules')
	const plugins = []
	const repositories = new Set(plan.repositories)
	const libraries = new Map()
	const soFiles = new Set()
	const components = []
	const jniDirs = new Set()
	function localFiles(folder, id) {
		const targets = new Map()
		const addSO = (name, abi) => {
			if (!androidAbis.includes(abi))
				throw new Error(id + ' 请将 ' + name + ' 放入 libs/<ABI>/ 目录')
			if (!targets.has(name)) targets.set(name, new Set())
			targets.get(name).add(abi)
			soFiles.add(abi + '/' + name)
		}
		for (const sub of ['libs', 'jniLibs']) {
			for (const path of files(join(folder, sub))) {
				if (path.endsWith('.so')) {
					addSO(basename(path), basename(dirname(path)))
					jniDirs.add(dirname(dirname(path)))
				} else if (/\.(aar|jar)$/.test(path)) {
					const bytes = readFileSync(path)
					const digest = createHash('sha256').update(bytes).digest('hex')
					if (libraries.has(digest)) continue
					libraries.set(digest, path)
					if (path.endsWith('.jar')) continue
					const aar = new AdmZip(bytes)
					const manifest = aar.readAsText('AndroidManifest.xml')
					if (manifest.includes(phone) && declaresPhone(xml(manifest, path)))
						phoneState = true
					for (const { entryName } of aar.getEntries()) {
						const match = entryName.match(/^jni\/([^/]+)\/([^/]+\.so)$/)
						if (match) addSO(match[2], match[1])
					}
				}
			}
		}
		for (const [name, abis] of targets)
			applyAndroidRequirements(plan, { abis: [...abis] }, id + '/' + name)
	}

	mkdirSync(dir, { recursive: true })
	copyPushConfig(project, dir, plan, 'android')
	const template = join(import.meta.dirname, 'android/app/src/main/AndroidManifest.xml')
	const main = xml(readFileSync(template, 'utf8'), template)
	const app = main.getElementsByTagName('application')[0]
	const replace = []
	if (plan.sdkFiles.includes('uni-map-tencent-release.aar')) replace.push('android:allowBackup')
	if (plan.modules.includes('uni-push')) replace.push('android:label')
	if (replace.length) app.setAttributeNS(tools, 'tools:replace', replace.join(','))
	if (plan.ad) {
		app.setAttributeNS(tools, 'tools:remove', 'android:usesCleartextTraffic')
		// 两个 SDK 的 FileProvider 使用同一 authority 和路径，保留运行时的声明。
		const provider = main.createElement('provider')
		provider.setAttributeNS(
			android,
			'android:name',
			'io.dcloud.openapi.base.service.provider.DCloudAdFileProvider'
		)
		provider.setAttributeNS(tools, 'tools:node', 'remove')
		app.appendChild(provider)
	}
	for (const [name, value] of Object.entries(plan.metadata)) {
		const tag = main.createElement('meta-data')
		tag.setAttributeNS(android, 'android:name', name)
		tag.setAttributeNS(android, 'android:value', value)
		app.appendChild(tag)
	}
	plan.permissionSources = {}
	const permissions = manifestPermissions(main, plan.permissionSources)
	permissions(config.permissions)
	if (debugBase)
		permissions(
			['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE'],
			'调试基座'
		)
	let phoneState = false
	const serializer = new XMLSerializer()
	function manifestFile(path, out) {
		const doc = xml(existsSync(path) ? readFileSync(path, 'utf8') : '<manifest/>', path)
		const namespace = doc.documentElement.getAttribute('package')
		doc.documentElement.removeAttribute('package')
		if (declaresPhone(doc)) phoneState = true
		writeFileSync(out, serializer.serializeToString(doc))
		return namespace
	}
	const nativeDir = join(project, 'nativeResources/android')
	localFiles(nativeDir, 'nativeResources/android')
	const overlay = join(project, 'AndroidManifest.xml')
	if (existsSync(overlay)) {
		plan.overlay = join(dir, 'project.xml')
		manifestFile(overlay, plan.overlay)
	}
	for (const item of existsSync(root) ? readdirSync(root, { withFileTypes: true }) : []) {
		if (!item.isDirectory() || item.name.startsWith('.')) continue
		const id = item.name
		const folder = join(root, id, 'utssdk/app-android')
		if (!/^[\w.-]+$/.test(id) || !existsSync(folder))
			throw new Error('无法识别导出的 Android 插件 ' + id)
		const data = readConfig(join(folder, 'config.json'))
		const gradle = data.project ?? {}
		for (const key of ['dependencies', 'components', 'permissions', 'repositories']) {
			if (data[key] != null && !Array.isArray(data[key]))
				throw new Error(id + ' config.json ' + key + ' 应为数组')
		}
		for (const key of ['plugins', 'dependencies', 'repositories']) {
			if (gradle[key] != null && !Array.isArray(gradle[key]))
				throw new Error(id + ' config.json project.' + key + ' 应为数组')
		}
		const gradlePlugins = gradle.plugins ?? []
		if (gradlePlugins.some((name) => !/^([\w-]+\.)+[\w-]+$/.test(name)))
			throw new Error(id + ' Gradle 插件 ID 无效')
		const classpath = (gradle.dependencies ?? []).map((entry) => coordinate(entry, id))
		for (const repo of [...(gradle.repositories ?? []), ...(data.repositories ?? [])]) {
			addMavenRepository(repositories, repo, id)
		}
		applyAndroidRequirements(plan, data, id)
		localFiles(folder, id)
		permissions(data.permissions, id)
		if (data.hooksClass) plan.hooks.push(...[data.hooksClass].flat())
		for (const component of data.components ?? []) {
			const previous = components.find((c) => c.name === component.name)
			if (
				!component.name ||
				!component.class ||
				(previous && previous.class !== component.class)
			)
				throw new Error(id + ' config.json 组件注册不完整或重名 ' + component.name)
			if (!previous) components.push(component)
		}
		const pluginDir = join(dir, 'uts-' + id)
		mkdirSync(pluginDir, { recursive: true })
		copyFileSync(
			join(import.meta.dirname, 'android/uts.gradle'),
			join(pluginDir, 'build.gradle')
		)
		const pkg = manifestFile(
			join(folder, 'AndroidManifest.xml'),
			join(pluginDir, 'AndroidManifest.xml')
		)
		const src = files(join(folder, 'src'))
			.filter((path) => /\.(kt|java)$/.test(path))
			.map((path) => ({ path, text: readFileSync(path, 'utf8') }))
		const index = src.find((file) => basename(file.path) === 'index.kt') ?? src[0]
		const sourcePackage = index?.text.match(/^\s*package\s+([\w.]+)/m)?.[1]
		const namespace =
			pkg ||
			data.utsMethodRegister?.split('.').slice(0, -1).join('.') ||
			sourcePackage ||
			'uts.sdk.modules.' + id.replace(/-(\w)/g, (_, c) => c.toUpperCase())
		const declared =
			readConfig(join(project, 'uni_modules', id, 'package.json')).uni_modules
				?.dependencies ?? []
		const imports = src.flatMap((file) =>
			Array.from(file.text.matchAll(/^\s*import\s+([\w.]+)/gm), (m) => m[1])
		)
		plugins.push({
			id,
			folder,
			namespace,
			sourcePackage,
			declared,
			imports,
			method: data.utsMethodRegister,
			gradlePlugins,
			classpath,
			maven: (data.dependencies ?? []).map((entry) => coordinate(entry, id))
		})
	}
	for (const plugin of plugins) {
		plugin.depends = plugins
			.filter(
				(other) =>
					other !== plugin &&
					(plugin.declared.includes(other.id) ||
						plugin.imports.some((path) =>
							path.startsWith((other.sourcePackage || other.namespace) + '.')
						))
			)
			.map((other) => other.id)
		delete plugin.declared
		delete plugin.imports
	}
	phoneState ||= declaresPhone(main)
	if (!phoneState)
		permissions(['<uses-permission android:name="' + phone + '" tools:node="remove"/>'])
	writeFileSync(join(dir, 'AndroidManifest.xml'), serializer.serializeToString(main))
	writeFileSync(join(dir, 'manifest.json'), vaporRuntimeManifest(manifest, plan.ad))
	plan.hooks = [...new Set(plan.hooks)]
	Object.assign(plan, {
		plugins,
		components,
		phoneState,
		nativeDir,
		repositories: [...repositories],
		libraries: [...libraries.values()],
		jniDirs: [...jniDirs],
		soFiles: [...soFiles].filter((path) => plan.abis.includes(path.split('/')[0]))
	})
	writeFileSync(join(dir, 'native.json'), JSON.stringify(plan, null, 2))
	return plan
}

export function verifyRegistration(dir, plugins, ad, sdkFiles = []) {
	const methods = plugins.filter((p) => p.method)
	const registrations = [
		['uni-verify', 'UtsSdkModulesDCloudUniVerify'],
		['uni-facialVerify', 'IoDcloudUtsUniFacialVerify'],
		['uni-push', 'UtsSdkModulesUniPush']
	].filter(([name]) => sdkFiles.includes(name + '-release.aar'))
	if (ad) registrations.push(['uni-ad', 'IoDcloudUtsUniAdDom2'])
	if (!methods.length && !registrations.length) return
	const table = readFileSync(
		join(
			dirname(dir),
			'generated/utsAutoRegister/release/java/io/dcloud/uts/generated/StaticUTSAutoRegister.java'
		),
		'utf8'
	)
	for (const [name, type] of registrations)
		if (!table.includes(type + 'AutoRegister.INSTANCE.registerMethods()'))
			throw new Error(name + ' 未生成 Vapor UTS 方法注册入口')
	for (const { id, method } of methods) {
		const registrars = files(
			join(dir, 'uts-' + id, 'build/generated/ksp/release/kotlin')
		).filter((path) => path.endsWith('AutoRegister.kt'))
		if (
			!registrars.some(
				(path) =>
					readFileSync(path, 'utf8').includes(method + '.') &&
					table.includes(basename(path, '.kt') + '.INSTANCE.registerMethods()')
			)
		)
			throw new Error(id + ' 未生成 UTS 方法注册入口 ' + method)
	}
}
