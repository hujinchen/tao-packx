import {
	existsSync,
	readdirSync,
	mkdirSync,
	mkdtempSync,
	copyFileSync,
	cpSync,
	renameSync,
	rmSync
} from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { files, readConfig } from './native.mjs'
import { iosModuleName, iosModulePlan, podDependencies } from './ios/modules.mjs'
import { androidModuleNames, androidModulePlan } from './android-uniapp/modules.mjs'

function artifacts(dir, platform, libraries, sources = []) {
	const android = platform === 'android'
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const file = join(dir, entry.name)
		if (entry.isDirectory()) {
			if (!android && /\.(xcframework|framework)$/i.test(entry.name)) libraries.push(file)
			else artifacts(file, platform, libraries, sources)
		} else if ((android ? /\.(aar|jar|so)$/i : /\.(a|dylib)$/i).test(entry.name)) {
			libraries.push(file)
		} else if (entry.name.endsWith(android ? '.kt' : '.swift')) {
			sources.push(file)
		}
	}
}

function pluginCache(workspace, project, appid, platform, id) {
	const key = createHash('sha256')
		.update(JSON.stringify([resolve(project), appid, platform, id]))
		.digest('hex')
	return join(workspace, '.local/plugins', key)
}

function readBundle(root, platform, id, name, importing = false) {
	const platformDir = join(root, platform)
	const libraries = []
	if (existsSync(platformDir)) artifacts(platformDir, platform, libraries)
	const file = join(root, 'package.json')
	if (!libraries.some((file) => !/\.so$/i.test(file)))
		throw new Error(
			`缺少 ${name} 的 ${platform} 离线包。请导入含 package.json 和 ${platform}/ 的授权目录，或在项目中补齐 nativeplugins/${id}/${platform}/ 和同级 package.json。`
		)
	if (!existsSync(file)) throw new Error(id + ' 离线包缺少 package.json，请选择完整插件目录。')
	const pkg = readConfig(file)
	if ((importing || pkg.id) && pkg.id !== id)
		throw new Error('插件 ID 不匹配，需要 ' + id + '，实际为 ' + (pkg.id || '空'))
	const config = pkg._dp_nativeplugin?.[platform]
	const registrations = config?.plugins
	if (
		!Array.isArray(registrations) ||
		!registrations.length ||
		registrations.some(
			(item) => !item?.name || !item.class || !['module', 'component'].includes(item.type)
		)
	)
		throw new Error(
			`请检查 ${id}/package.json 的 _dp_nativeplugin.${platform}.plugins 注册信息`
		)
	if (
		id === 'lemonjk-FileSelect' &&
		!registrations.some((item) => item.name === id && item.type === 'module')
	)
		throw new Error(`${id} 离线包缺少同名 ${platform} module 注册，请检查 package.json`)
	const dependencies = platform === 'ios' ? podDependencies(config, id) : undefined
	return { root, platformDir, libraries, config, dependencies }
}

export function importUniAppPlugin(project, { platform, workspace, id, folder }) {
	const source = readConfig(join(project, 'manifest.json'))
	const inspection = inspectUniAppPlugins(project, { platform, workspace, source })
	const plugin = inspection.nativePlugins.find((item) => item.id === id)
	if (!plugin) throw new Error('当前项目和平台未声明此插件')
	if (plugin.imported) throw new Error('请先移除已导入的离线包')
	const bundle = readBundle(folder, platform, id, plugin.name, true)
	const cache = pluginCache(workspace, project, source.appid, platform, id)
	mkdirSync(dirname(cache), { recursive: true })
	const temp = mkdtempSync(cache + '-')
	try {
		copyFileSync(join(folder, 'package.json'), join(temp, 'package.json'))
		cpSync(bundle.platformDir, join(temp, platform), {
			recursive: true,
			verbatimSymlinks: true
		})
		renameSync(temp, cache)
	} finally {
		rmSync(temp, { recursive: true, force: true })
	}
}

// 源码预检不能用旧的 unpackage 判断本次有哪些 UTS 插件参与构建。
export function previewUniAppPlugins(project, options) {
	const { modules, nativePlugins, missing, moduleIssues, modulePlan } = inspectUniAppPlugins(
		project,
		options
	)
	const dir = join(project, 'uni_modules')
	const uts = []
	if (existsSync(dir)) {
		for (const id of readdirSync(dir)) {
			const sdk = join(dir, id, 'utssdk')
			if (
				!existsSync(join(sdk, 'app-' + options.platform)) &&
				!existsSync(join(sdk, 'index.uts'))
			)
				continue
			uts.push({ id, encrypted: existsSync(join(dir, id, 'encrypt')) })
		}
	}
	return {
		modules,
		associatedDomains:
			!!modulePlan?.entitlements?.['com.apple.developer.associated-domains']?.length,
		plugins: nativePlugins.map(({ id, name, config, imported, issue, skippable }) => ({
			skippable,
			id,
			name,
			imported,
			issue,
			cloud: !!config.__plugin_info__?.isCloud
		})),
		uts,
		moduleIssues,
		blocked: missing.length + moduleIssues.length,
		warnings: uts.filter((item) => item.encrypted).length
	}
}

export function inspectUniAppPlugins(
	project,
	{
		platform,
		resources,
		workspace,
		packageName,
		source = readConfig(join(project, 'manifest.json'))
	} = {}
) {
	if (!['android', 'ios'].includes(platform)) throw new Error('platform 必须是 android 或 ios')
	const plus = source['app-plus'] ?? {}
	if (!source['app-plus'] && (source['uni-app-x'] || source['app-android'] || source['app-ios']))
		throw new Error('项目不是普通 uni-app，manifest.json 缺少 app-plus')

	const modules = Object.keys(plus.modules ?? {})
	const moduleIssues = modules
		.filter((key) =>
			platform === 'ios' ? iosModuleName(key) === undefined : !androidModuleNames.has(key)
		)
		.map(
			(key) =>
				'普通 uni-app ' + (platform === 'ios' ? 'iOS' : 'Android') + ' 未适配模块 ' + key
		)
	const issues = [...moduleIssues]
	const nativePlugins = []
	for (const [id, config] of Object.entries(plus.nativePlugins ?? {})) {
		if (!/^[\w-][\w.-]*$/.test(id)) throw new Error('原生插件 ID 不合法 ' + id)
		const info = config.__plugin_info__
		const platforms = info?.platforms
			?.toString()
			.toLowerCase()
			.split(/\s*,\s*/)
		if (platforms && !platforms.includes(platform)) continue
		const cache = workspace && pluginCache(workspace, project, source.appid, platform, id)
		const imported = !!cache && existsSync(cache)
		const root = imported ? cache : join(project, 'nativeplugins', id)
		const plugin = {
			id,
			name: info?.name || id,
			config,
			imported,
			root,
			bundle: null,
			missing: true
		}
		nativePlugins.push(plugin)
		try {
			plugin.bundle = readBundle(root, platform, id, plugin.name)
			plugin.missing = false
		} catch (error) {
			plugin.issue = error.message
			plugin.skippable = /缺少 .*离线包/.test(error.message)
			issues.push(plugin.issue)
		}
	}

	// HX 将实际参与本次发行的 UTS 插件导出到与 AppID 并列的 uni_modules 目录。
	const nativeUniModules = []
	const modulesDir = resources && join(dirname(resources), 'uni_modules')
	if (modulesDir && existsSync(modulesDir)) {
		const entry = platform === 'android' ? 'index.kt' : 'index.swift'
		for (const name of readdirSync(modulesDir)) {
			const platformDir = [
				join(modulesDir, name, 'utssdk', 'app-' + platform),
				join(modulesDir, name, 'app-' + platform)
			].find(existsSync)
			if (!platformDir) continue
			const path = join(project, 'uni_modules', name)
			const config = readConfig(join(platformDir, 'config.json'))
			const libraries = []
			const sources = []
			artifacts(platformDir, platform, libraries, sources)
			nativeUniModules.push({ name, path, platformDir, config, libraries, sources })
			if (
				!sources.some((file) => file.endsWith('/' + entry) || file.endsWith('\\' + entry))
			) {
				const encrypted =
					existsSync(join(path, 'encrypt')) ||
					(resources && existsSync(join(resources, 'www/uni_modules', name, 'encrypt')))
				const hint = encrypted
					? '加密 UTS 插件需取得源码授权版，再用 HBuilderX 重新导出。'
					: existsSync(join(platformDir, 'index.uts'))
						? '当前只有 UTS 源码，需要编译适配后再打包。'
						: '请检查 UTS 插件源码并用 HBuilderX 重新导出。'
				const issue = `uni_modules/${name} 缺少 ${platform} 原生入口 ${entry}。${hint}`
				issues.push(issue)
				nativeUniModules.at(-1).issue = issue
				nativeUniModules.at(-1).skippable = true
			}
		}
	}
	let modulePlan
	try {
		modulePlan =
			platform === 'ios'
				? iosModulePlan(project, plus, modules, nativeUniModules)
				: androidModulePlan(project, plus, nativePlugins, nativeUniModules, packageName)
	} catch (error) {
		moduleIssues.push(error.message)
		issues.push(error.message)
	}
	return {
		modules,
		modulePlan,
		moduleIssues,
		nativeUniModules,
		nativePlugins,
		missing: nativePlugins.filter((plugin) => plugin.missing),
		issues,
		canSkip:
			issues.length > 0 &&
			!moduleIssues.length &&
			[...nativePlugins, ...nativeUniModules].every((item) => !item.issue || item.skippable),
		ready: !issues.length
	}
}

// 仅过滤导出 www 中的插件开发文件。原生编译仍从与 AppID 并列的 uni_modules 读取。
export function pluginSourceFiles(www) {
	return files(join(www, 'uni_modules'))
		.map((file) => relative(www, file).split(sep).join('/'))
		.filter((file) => {
			const path = file.split('/').slice(2).join('/')
			return (
				/^(?:utssdk\/|(?:encrypt|package\.json|readme\.md|changelog\.md)$)/i.test(path) ||
				(!path.startsWith('static/') && /\.(?:u?vue|uts|ets|kt|swift)$/i.test(path))
			)
		})
}

export function pluginsForBuild(inspection, allowMissingPlugins) {
	const { issues, canSkip, nativePlugins, nativeUniModules } = inspection
	if (issues.length && !(canSkip && allowMissingPlugins)) {
		const hint = canSkip ? '\n仅供测试时可加 --allow-missing-plugins 进行风险打包。' : ''
		throw new Error(issues.join('\n') + hint)
	}
	return {
		...inspection,
		nativePlugins: nativePlugins.filter((plugin) => plugin.bundle),
		nativeUniModules: nativeUniModules.filter((module) => !module.issue),
		skipped: issues
	}
}
