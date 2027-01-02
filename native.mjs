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

export function vaporAndroidPlan(project, source, exported, availableSdkFiles) {
	const config = (exported ?? source)['app-android']?.distribute ?? {}
	const settings = { ...source.app?.distribute?.android, ...source['app-android']?.distribute }
	const ad = vaporAd(source, 'android', exported)
	const modules = { ...config.modules }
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
	const push = config.modules?.['uni-push']
	if (push) {
		const id =
			push.appid ||
			placeholders.PUSH_APPID ||
			placeholders.GETUI_APPID ||
			placeholders.GETUI_APP_ID
		if (!id?.trim())
			throw new Error(
				'uni-push 缺少个推 AppID，请在 nativeResources/android/manifestPlaceholders.json 设置 PUSH_APPID'
			)
		if (Object.keys(push).some((key) => key !== 'appid'))
			throw new Error('uni-push 仅适配国内个推基础通道，暂不支持厂商或 FCM 配置')
		Object.assign(plan.placeholders, {
			GETUI_APPID: id,
			GETUI_APP_ID: id,
			PUSH_APPID: id,
			dcloud_unipush_auto_notification:
				placeholders.dcloud_unipush_auto_notification ?? 'false'
		})
		plan.repositories.push('https://mvn.getui.com/nexus/content/repositories/releases')
		plan.maven.push('com.getui:gtc-dcloud:3.2.16.7')
	}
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
	const template = join(import.meta.dirname, 'android/app/src/main/AndroidManifest.xml')
	const main = xml(readFileSync(template, 'utf8'), template)
	const app = main.getElementsByTagName('application')[0]
	const replace = []
	if (plan.sdkFiles.includes('uni-map-tencent-release.aar')) replace.push('android:allowBackup')
	if (config.modules?.['uni-push']) replace.push('android:label')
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

export function verifyRegistration(dir, plugins, ad) {
	const methods = plugins.filter((p) => p.method)
	if (!methods.length && !ad) return
	const table = readFileSync(
		join(
			dirname(dir),
			'generated/utsAutoRegister/release/java/io/dcloud/uts/generated/StaticUTSAutoRegister.java'
		),
		'utf8'
	)
	if (ad && !table.includes('IoDcloudUtsUniAdDom2AutoRegister.INSTANCE.registerMethods()'))
		throw new Error('uni-ad 未生成 Vapor UTS 方法注册入口')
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
