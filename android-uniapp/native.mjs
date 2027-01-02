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
import { inspectUniAppPlugins, pluginsForBuild, pluginSourceFiles } from '../uniapp-plugins.mjs'
import { projectManifest } from '../project.mjs'
import { applyAndroidRequirements, copyPushConfig, files, manifestPermissions } from '../native.mjs'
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
	source = projectManifest(project),
	inspection = inspectUniAppPlugins(project, {
		platform: 'android',
		packageName,
		resources,
		source,
		workspace
	})
}) {
	const {
		nativePlugins: plugins,
		nativeUniModules: uts,
		skipped,
		modulePlan
	} = pluginsForBuild(inspection, allowMissingPlugins)
	const plus = source['app-plus'] ?? {}
	const config = plus.distribute?.android ?? {}
	const nativeDir = join(project, 'nativeResources/android')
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
	const permissionSources = {}
	const permissions = manifestPermissions(main, permissionSources)
	permissions(config.permissions)
	const plan = {
		debugBase,
		push: !!plus.modules?.Push && !modulePlan.standaloneFcm,
		channels: modulePlan.channels,
		hms: modulePlan.hms,
		fcm: modulePlan.fcm,
		standaloneFcm: modulePlan.standaloneFcm,
		pushConfig: modulePlan.pushConfig,
		univerify: !!modulePlan.services.oauth?.some(([name]) => name === 'univerify'),
		permissionSources,
		excludedResources: resources ? pluginSourceFiles(join(resources, 'www')) : [],
		...modulePlan.settings,
		plugins: plugins.map(({ id }) => ({ id })),
		uts: [],
		maven: [...modulePlan.maven],
		repositories: modulePlan.repositories,
		hooks: [],
		components: [],
		placeholders: { ...modulePlan.placeholders },
		resourceDirs: [nativeDir],
		jniDirs: [],
		soFiles: []
	}
	copyPushConfig(project, dir, plan, 'android-uniapp')
	const libs = androidModules({
		sdk,
		dir,
		services: modulePlan.services,
		wxid: modulePlan.wxid,
		packageName,
		plus,
		properties,
		application,
		permissions,
		plan,
		uts
	})
	const registrationXml = serialize(properties)
	writeFileSync(propertiesPath, registrationXml)
	if (plan.push) {
		const entry = main.getElementsByTagName('activity')[0]
		const filter = application('intent-filter', {}, entry)
		application('action', { name: 'android.intent.action.VIEW' }, filter)
		for (const kind of ['DEFAULT', 'BROWSABLE'])
			application('category', { name: 'android.intent.category.' + kind }, filter)
		application('data', { scheme: 'unipush', host: 'io.dcloud.unipush', path: '/' }, filter)
		if (plan.channels.includes('oppo')) {
			const oppo = application('intent-filter', {}, entry)
			application('action', { name: 'android.intent.action.oppopush' }, oppo)
			application('category', { name: 'android.intent.category.DEFAULT' }, oppo)
		}
	}
	if (plan.standaloneFcm) {
		// 5.39 和 5.42 的 AAR 清单多了一层 aps，实际类在 io.dcloud.feature.fcm。
		const stale = application('service', { name: 'io.dcloud.feature.aps.fcm.FCMVendorService' })
		stale.setAttributeNS('http://schemas.android.com/tools', 'tools:node', 'remove')
		const service = application('service', {
			name: 'io.dcloud.feature.fcm.FCMVendorService',
			exported: 'false'
		})
		application(
			'action',
			{ name: 'com.google.firebase.MESSAGING_EVENT' },
			application('intent-filter', {}, service)
		)
	}
	if (config.schemes) {
		const filter = application('intent-filter', {}, main.getElementsByTagName('activity')[0])
		application('action', { name: 'android.intent.action.VIEW' }, filter)
		for (const kind of ['DEFAULT', 'BROWSABLE'])
			application('category', { name: 'android.intent.category.' + kind }, filter)
		for (const scheme of config.schemes.split(','))
			application('data', { scheme: scheme.trim() }, filter)
	}
	function mergeManifest(path, origin, override = false) {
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
				permissions([serialize(element)], origin, override)
			else if (element.tagName !== 'uses-sdk')
				main.documentElement.insertBefore(main.importNode(element, true), applicationNode)
		}
	}
	libs.push(...files(nativeDir).filter((p) => /\.(so|aar|jar)$/i.test(p)))
	const registrations = []
	for (const { id, bundle, config: params } of plugins) {
		const { platformDir, config: cfg, libraries } = bundle
		permissions(cfg.permissions, id)
		libs.push(...libraries)
		plan.resourceDirs.push(platformDir)
		mergeManifest(join(platformDir, 'AndroidManifest.xml'), id)
		for (const [key, spec] of Object.entries(cfg.parameters ?? {})) {
			if (params[key] == null) continue
			if (spec.placeholder) plan.placeholders[spec.placeholder] = params[key]
			if (!spec.key) continue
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
	// 只排除已知 SDK 附带且未被项目或插件请求的权限。带 selector 的删除节点在 AGP 8.12 会留在成品中。
	const implicit = new Set()
	if (libs.some((path) => basename(path) === 'msa_mdid_1.0.13.aar'))
		implicit.add('android.permission.READ_PHONE_STATE')
	if (plan.univerify) implicit.add('android.permission.MODIFY_PHONE_STATE')
	function preserveRequests(doc) {
		for (const node of doc.getElementsByTagName('uses-permission'))
			implicit.delete(node.getAttributeNS(android, 'name'))
	}
	for (const { name: id, platformDir: folder, config: cfg, libraries, sources } of uts) {
		permissions(cfg.permissions, id)
		libs.push(...libraries)
		if (cfg.hooksClass) plan.hooks.push(...[cfg.hooksClass].flat())
		plan.components.push(...(cfg.components ?? []))
		const dest = join(dir, 'uts-' + id)
		mkdirSync(dest, { recursive: true })
		const path = join(folder, 'AndroidManifest.xml')
		const library = existsSync(path) ? load(path) : xml('<manifest/>')
		preserveRequests(library)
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
	mergeManifest(
		join(nativeDir, 'AndroidManifest.xml'),
		'nativeResources/android/AndroidManifest.xml',
		true
	)
	mergeManifest(join(project, 'AndroidManifest.xml'), 'AndroidManifest.xml', true)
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
		if (path.endsWith('.aar')) {
			const aar = new AdmZip(data)
			const text = aar.readAsText('AndroidManifest.xml')
			if (basename(path) !== 'msa_mdid_1.0.13.aar' && text.includes('PHONE_STATE'))
				preserveRequests(xml(text))
			for (const { entryName } of aar.getEntries()) {
				const match = entryName.match(/^jni\/([^/]+)\/([^/]+\.so)$/)
				if (match) addSO(match[1], match[2])
			}
		}
	}
	preserveRequests(main)
	plan.excludedPermissions = [...implicit]
	for (const name of implicit)
		permissions(
			[`<uses-permission android:name="${name}" tools:node="remove"/>`],
			'SDK 默认排除'
		)
	writeFileSync(join(dir, 'AndroidManifest.xml'), serialize(main))
	for (const [name, abis] of so) applyAndroidRequirements(plan, { abis: [...abis] }, name)
	plan.soFiles = plan.abis.flatMap((abi) => [...so.keys()].map((name) => abi + '/' + name))
	plan.libraries = [...binaries.values()]
	plan.maven = [...new Set(plan.maven)]
	writeFileSync(join(dir, 'native.json'), JSON.stringify(plan))
	plan.registrationXml = registrationXml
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
	if (zip.readAsText('assets/data/dcloud_properties.xml') !== native.registrationXml)
		throw new Error('APK 模块注册与本次生成的 dcloud_properties.xml 不一致')
	if (native.excludedResources.some((path) => zip.getEntry(base + path)))
		throw new Error('APK 仍含插件开发文件，请检查资源合并')
	for (const name of native.excludedPermissions)
		if (badging.includes(`name='${name}'`)) throw new Error('APK 仍含已排除权限 ' + name)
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
	const classes = new Set([
		'io.dcloud.PandoraEntry',
		'io.dcloud.PandoraEntryActivity',
		...native.featureClasses
	])
	if (native.push) {
		classes.add('com.igexin.sdk.PushManager')
		for (const name of native.channels) {
			if (['mainland', 'gp', 'fcm'].includes(name)) continue
			const vendor = name === 'hms' ? 'huawei' : name
			classes.add('com.igexin.assist.control.' + vendor + '.ManufacturePushManager')
		}
	}
	if (native.fcm)
		classes.add(
			native.standaloneFcm
				? 'io.dcloud.feature.fcm.FCMVendorService'
				: 'com.igexin.sdk.FcmPushService'
		)
	if (native.univerify) classes.add('com.getui.gtc.GtcManager')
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
