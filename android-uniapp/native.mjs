import {
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
	cpSync,
	rmSync,
	copyFileSync
} from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import AdmZip from 'adm-zip'
import { inspectUniAppPlugins } from '../uniapp-plugins.mjs'
import { projectManifest } from '../project.mjs'
import { readConfig, files, coordinate, manifestPermissions } from '../native.mjs'
import { androidModules } from './modules.mjs'

const android = 'http://schemas.android.com/apk/res/android'
const serialize = (doc) => new XMLSerializer().serializeToString(doc)
const xml = (text) => new DOMParser().parseFromString(text, 'application/xml')
const load = (path) => xml(readFileSync(path, 'utf8'))

function controlApp(doc) {
	const apps = [...doc.getElementsByTagName('*')].filter((item) => item.hasAttribute('appid'))
	if (apps.length !== 1) throw new Error('dcloud_control.xml 应当包含唯一的 appid')
	return apps[0]
}

export function prepareUniAndroid({
	project,
	resources,
	manifest,
	sdk,
	dir,
	workspace,
	allowMissingPlugins = false,
	debugBase = false,
	packageName,
	source = projectManifest(project)
}) {
	const inspection = inspectUniAppPlugins(project, {
		platform: 'android',
		resources,
		source,
		workspace
	})
	const skipped = inspection.issues.filter(
		(issue) =>
			inspection.nativePlugins.some((plugin) => plugin.issue === issue && plugin.skippable) ||
			inspection.nativeUniModules.some((module) => module.issue === issue && module.skippable)
	)
	const hard = inspection.issues.filter((issue) => !skipped.includes(issue))
	if (hard.length || (inspection.issues.length && !allowMissingPlugins))
		throw new Error(inspection.issues.join('\n'))
	const uts = inspection.nativeUniModules.filter((module) => !skipped.includes(module.issue))
	const plugins = inspection.nativePlugins.filter((plugin) => plugin.bundle)
	const plus = source['app-plus'] ?? {}
	const config = plus.distribute?.android ?? {}
	const nativeDir = join(project, 'nativeResources/android')
	const placeholdersPath = join(nativeDir, 'manifestPlaceholders.json')
	rmSync(dir, { recursive: true, force: true })
	const data = join(dir, 'assets/data')
	cpSync(join(sdk, 'SDK/assets/data'), data, { recursive: true })
	const control = join(data, 'dcloud_control.xml')
	const doc = load(control)
	const app = controlApp(doc)
	app.setAttribute('appid', manifest.id)
	for (const el of [app, doc.documentElement]) {
		el.removeAttribute('debug')
		el.removeAttribute('syncDebug')
	}
	if (debugBase) {
		doc.documentElement.setAttribute('debug', 'true')
		doc.documentElement.setAttribute('syncDebug', 'true')
	}
	writeFileSync(control, serialize(doc))
	const propertiesPath = join(data, 'dcloud_properties.xml')
	const properties = load(propertiesPath)
	const main = load(join(import.meta.dirname, 'app/src/main/AndroidManifest.xml'))
	const applicationNode = main.getElementsByTagName('application')[0]
	function application(tag, attrs, parent = applicationNode) {
		const node = main.createElement(tag)
		for (const [key, value] of Object.entries(attrs))
			node.setAttributeNS(android, 'android:' + key, value)
		parent.appendChild(node)
		return node
	}
	const permissions = manifestPermissions(main)
	permissions(config.permissions)
	if (debugBase)
		permissions(['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE'])
	const plan = {
		debugBase,
		minSdk: Math.max(23, Number(config.minSdkVersion ?? 23)),
		targetSdk: Number(config.targetSdkVersion ?? 36),
		abis: config.abiFilters?.length ? config.abiFilters : ['arm64-v8a', 'armeabi-v7a'],
		plugins: plugins.map(({ id }) => ({ id })),
		uts: [],
		maven: [],
		hooks: [],
		components: [],
		placeholders: readConfig(placeholdersPath),
		resourceDirs: [nativeDir],
		jniDirs: [],
		soFiles: []
	}
	const libs = androidModules({
		sdk,
		dir,
		placeholdersPath,
		packageName,
		plus,
		properties,
		application,
		permissions,
		plan,
		uts
	})
	writeFileSync(propertiesPath, serialize(properties))
	if (config.schemes) {
		const filter = application('intent-filter', {}, main.getElementsByTagName('activity')[0])
		application('action', { name: 'android.intent.action.VIEW' }, filter)
		for (const kind of ['DEFAULT', 'BROWSABLE'])
			application('category', { name: 'android.intent.category.' + kind }, filter)
		for (const scheme of config.schemes.split(','))
			application('data', { scheme: scheme.trim() }, filter)
	}
	function mergeManifest(path) {
		if (!existsSync(path)) return
		const overlay = load(path)
		for (const element of overlay.documentElement.childNodes) {
			if (element.nodeType !== 1) continue
			if (element.tagName === 'application') {
				for (const attr of element.attributes)
					applicationNode.setAttributeNS(attr.namespaceURI, attr.name, attr.value)
				for (const child of element.childNodes)
					applicationNode.appendChild(main.importNode(child, true))
			} else if (
				element.tagName.startsWith('uses-permission') ||
				element.tagName === 'uses-feature'
			)
				permissions([serialize(element)])
			else if (element.tagName !== 'uses-sdk')
				main.documentElement.insertBefore(main.importNode(element, true), applicationNode)
		}
	}
	libs.push(...files(nativeDir).filter((p) => /\.(so|aar|jar)$/i.test(p)))
	function dependencies(id, cfg, libraries) {
		plan.minSdk = Math.max(plan.minSdk, Number(cfg.minSdkVersion ?? 1))
		if (cfg.abis?.length) plan.abis = plan.abis.filter((a) => cfg.abis.includes(a))
		permissions(cfg.permissions)
		for (const dep of cfg.dependencies ?? []) plan.maven.push(coordinate(dep, id))
		libs.push(...libraries)
	}
	const registrations = []
	for (const { id, bundle, config: params } of plugins) {
		const { platformDir, config: cfg, libraries } = bundle
		dependencies(id, cfg, libraries)
		plan.resourceDirs.push(platformDir)
		mergeManifest(join(platformDir, 'AndroidManifest.xml'))
		for (const [key, spec] of Object.entries(cfg.parameters ?? {})) {
			if (!spec.key || params[key] == null) continue
			const value = spec.value
				? spec.value.replace(/\$\{([^}]+)\}/g, (_, name) => params[name] ?? '')
				: params[key]
			if (spec.type === 'manifestPlaceholders') plan.placeholders[spec.key] = value
			else application('meta-data', { name: spec.key, value: String(value) })
		}
		registrations.push({ plugins: cfg.plugins, hooksClass: cfg.hooksClass })
	}
	plan.registrations = registrations
	writeFileSync(
		join(dir, 'assets/dcloud_uniplugins.json'),
		JSON.stringify({ nativePlugins: registrations })
	)
	for (const { name: id, platformDir: folder, config: cfg, libraries, sources } of uts) {
		dependencies(id, cfg, libraries)
		if (cfg.hooksClass) plan.hooks.push(...[cfg.hooksClass].flat())
		plan.components.push(...(cfg.components ?? []))
		const dest = join(dir, 'uts-' + id)
		mkdirSync(dest, { recursive: true })
		const path = join(folder, 'AndroidManifest.xml')
		const library = existsSync(path) ? load(path) : xml('<manifest/>')
		const namespace =
			library.documentElement.getAttribute('package') ||
			readFileSync(
				sources.find((p) => basename(p) === 'index.kt'),
				'utf8'
			).match(/^\s*package\s+([\w.]+)/m)?.[1]
		if (!namespace) throw new Error('无法识别 UTS 插件原生包名 ' + id)
		library.documentElement.removeAttribute('package')
		writeFileSync(join(dest, 'AndroidManifest.xml'), serialize(library))
		copyFileSync(join(import.meta.dirname, 'uts.gradle'), join(dest, 'build.gradle'))
		plan.uts.push({ id, folder, namespace })
		plan.plugins.push({ id })
	}
	mergeManifest(join(nativeDir, 'AndroidManifest.xml'))
	mergeManifest(join(project, 'AndroidManifest.xml'))
	writeFileSync(join(dir, 'AndroidManifest.xml'), serialize(main))
	const binaries = new Map()
	const so = new Map()
	function addSO(abi, name) {
		if (!so.has(name)) so.set(name, new Set())
		so.get(name).add(abi)
	}
	for (const path of libs) {
		if (path.endsWith('.so')) {
			const root = dirname(dirname(path))
			if (!plan.jniDirs.includes(root)) plan.jniDirs.push(root)
			addSO(basename(dirname(path)), basename(path))
			continue
		}
		const data = readFileSync(path)
		const sha = createHash('sha256').update(data).digest('hex')
		if (binaries.has(sha)) continue
		binaries.set(sha, path)
		if (path.endsWith('.aar'))
			for (const { entryName } of new AdmZip(data).getEntries()) {
				const match = entryName.match(/^jni\/([^/]+)\/([^/]+\.so)$/)
				if (match) addSO(match[1], match[2])
			}
	}
	for (const [name, abis] of so) {
		plan.abis = plan.abis.filter((abi) => abis.has(abi))
		if (!plan.abis.length) throw new Error(name + ' 与应用或插件没有共同 ABI')
	}
	if (!plan.abis.length) throw new Error('插件与应用没有共同 ABI')
	plan.soFiles = plan.abis.flatMap((abi) => [...so.keys()].map((name) => abi + '/' + name))
	plan.libraries = [...binaries.values()]
	plan.maven = [...new Set(plan.maven)]
	writeFileSync(join(dir, 'native.json'), JSON.stringify(plan))
	plan.skippedPlugins = skipped
	return plan
}

export function verifyUniApk({
	apk,
	badging,
	manifest,
	packageName,
	native,
	appkey,
	xmltree,
	debugBase = false
}) {
	if (/android:extractNativeLibs\([^)]*\)=\(type 0x12\)0x0\b/.test(xmltree))
		throw new Error('APK 禁用了解压原生库，uniapp-v8 可能启动白屏，请检查 useLegacyPackaging')
	const zip = new AdmZip(apk)
	const base = 'assets/apps/' + manifest.id + '/www/'
	const key = xmltree
		.split(/^\s*E: /m)
		.find((s) => s.startsWith('meta-data ') && s.includes('="dcloud_appkey"'))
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
		!badging.includes("launchable-activity: name='io.dcloud.PandoraEntry'") ||
		!xmltree.includes('="io.dcloud.PandoraEntryActivity"') ||
		badging.includes('application-debuggable') ||
		!key?.includes('="' + appkey + '"') ||
		['manifest.json', 'app-service.js', 'app-config.js'].some(
			(name) => !zip.getEntry(base + name)
		) ||
		!zip.getEntry('assets/data/dcloud_properties.xml') ||
		native.soFiles.some((path) => !zip.getEntry('lib/' + path))
	)
		throw new Error(
			'普通 uni-app APK 校验失败，请检查包名、版本、AppKey、启动 Activity、ABI 和资源'
		)
	const actual = JSON.parse(zip.readAsText(base + 'manifest.json'))
	const control = xml(zip.readAsText('assets/data/dcloud_control.xml'))
	for (const attr of ['debug', 'syncDebug']) {
		if ((control.documentElement.getAttribute(attr) === 'true') !== debugBase)
			throw new Error('APK 的 dcloud_control.xml 调试配置不匹配')
	}
	if (
		controlApp(control).getAttribute('appid') !== manifest.id ||
		actual.id !== manifest.id ||
		String(actual.version.code) !== String(manifest.version.code) ||
		actual.version.name !== manifest.version.name
	)
		throw new Error('APK 中的 AppID、版本或 dcloud_control.xml 与导出资源不一致')
	const registered = JSON.parse(zip.readAsText('assets/dcloud_uniplugins.json')).nativePlugins
	const classes = new Set(['io.dcloud.PandoraEntry', 'io.dcloud.PandoraEntryActivity'])
	if (debugBase) classes.add('io.dcloud.debug.WebSocketService')
	for (const item of native.registrations) {
		for (const plugin of item.plugins) {
			if (
				!registered.some((group) =>
					group.plugins.some(
						(p) =>
							p.name === plugin.name &&
							p.type === plugin.type &&
							p.class === plugin.class
					)
				)
			)
				throw new Error('APK 缺少原生插件注册 ' + plugin.name)
			classes.add(plugin.class)
		}
		if (item.hooksClass) classes.add(item.hooksClass)
	}
	for (const entry of zip.getEntries().filter((e) => /^classes\d*\.dex$/.test(e.entryName))) {
		const dex = entry.getData()
		for (const name of classes)
			if (dex.includes('L' + name.replaceAll('.', '/') + ';')) classes.delete(name)
	}
	if (classes.size) throw new Error('APK 缺少类 ' + [...classes].join(', '))
}
