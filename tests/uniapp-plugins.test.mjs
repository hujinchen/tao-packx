import test from 'node:test'
import plist from 'plist'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import {
	importUniAppPlugin,
	inspectUniAppPlugins,
	pluginsForBuild,
	previewUniAppPlugins
} from '../uniapp-plugins.mjs'

function fixture(t) {
	const project = mkdtempSync(join(tmpdir(), 'tao-packx-uniapp-plugins-'))
	t.after(() => rmSync(project, { recursive: true, force: true }))
	writeFileSync(
		join(project, 'manifest.json'),
		JSON.stringify({
			'app-plus': {
				modules: { Camera: {}, Payment: {} },
				nativePlugins: {
					'lemonjk-FileSelect': {
						__plugin_info__: { name: 'APP文件选择', url: 'https://example.test/plugin' }
					}
				}
			}
		})
	)
	return project
}

test('列出官方模块，区分纯 JS uni_modules，并报告缺失的私有/云插件包', (t) => {
	const project = fixture(t)
	mkdirSync(join(project, 'uni_modules/uni-icons/components'), { recursive: true })
	writeFileSync(join(project, 'uni_modules/uni-icons/components/uni-icons.vue'), '<template/>')
	const result = inspectUniAppPlugins(project, { platform: 'android' })
	assert.deepEqual(result.modules, ['Camera', 'Payment'])
	assert.deepEqual(result.nativeUniModules, [])
	assert.equal(result.nativePlugins[0].id, 'lemonjk-FileSelect')
	assert.equal(result.missing.length, 1)
	assert.equal(result.ready, false)
	assert.match(result.issues[0], /nativeplugins\/lemonjk-FileSelect\/android/)
})

test('检测到平台离线插件库时提供可供构建端接入的路径', (t) => {
	const project = fixture(t)
	const library = join(project, 'nativeplugins/lemonjk-FileSelect/android/libs/select.aar')
	mkdirSync(join(library, '..'), { recursive: true })
	writeFileSync(library, 'aar')
	writeFileSync(
		join(project, 'nativeplugins/lemonjk-FileSelect/package.json'),
		JSON.stringify({
			id: 'lemonjk-FileSelect',
			_dp_nativeplugin: {
				android: {
					plugins: [{ name: 'lemonjk-FileSelect', type: 'module', class: 'FileSelect' }]
				}
			}
		})
	)
	const result = inspectUniAppPlugins(project, { platform: 'android' })
	assert.equal(result.ready, true)
	assert.equal(result.canSkip, false)
	assert.deepEqual(result.missing, [])
	assert.deepEqual(result.nativePlugins[0].bundle.libraries, [library])
})

test('包含原生 UTS 源码但没有已编译库的 uni_module 不会误判为可集成', (t) => {
	const project = fixture(t)
	const resources = join(project, 'unpackage/resources/__UNI__test')
	const source = join(
		project,
		'unpackage/resources/uni_modules/scan/utssdk/app-android/index.uts'
	)
	mkdirSync(join(source, '..'), { recursive: true })
	writeFileSync(source, 'export function scan() {}')
	const result = inspectUniAppPlugins(project, { platform: 'android', resources })
	assert.equal(result.nativeUniModules.length, 1)
	assert.equal(result.ready, false)
	assert.ok(result.issues.some((issue) => issue.includes('需要编译适配')))
})

test('导出后仅允许跳过缺失的原生实现，混有注册错误时禁止风险打包', (t) => {
	const project = fixture(t)
	const resources = join(project, 'unpackage/resources/__UNI__test')
	const options = { platform: 'android', resources }
	mkdirSync(join(resources, '../uni_modules/lime-scancode/utssdk/app-android'), {
		recursive: true
	})
	mkdirSync(join(project, 'uni_modules/lime-scancode/encrypt'), { recursive: true })
	const missing = inspectUniAppPlugins(project, options)
	assert.equal(missing.canSkip, true)
	assert.match(missing.issues[1], /lime-scancode.*index\.kt.*加密 UTS/)
	assert.throws(() => pluginsForBuild(missing, false), /--allow-missing-plugins/)
	const plan = pluginsForBuild(missing, true)
	assert.deepEqual(plan.skipped, missing.issues)
	assert.deepEqual(plan.nativePlugins, [])
	assert.deepEqual(plan.nativeUniModules, [])

	const plugin = join(project, 'nativeplugins/lemonjk-FileSelect')
	mkdirSync(join(plugin, 'android'), { recursive: true })
	writeFileSync(join(plugin, 'android/select.aar'), '')
	writeFileSync(join(plugin, 'package.json'), '{}')
	const invalid = inspectUniAppPlugins(project, options)
	assert.equal(invalid.canSkip, false)
	assert.throws(() => pluginsForBuild(invalid, true), /注册信息/)
})

test('使用项目中已授权的 iOS 原生插件目录', (t) => {
	const project = fixture(t)
	const resources = join(project, 'resources')
	const library = join(project, 'nativeplugins/lemonjk-FileSelect/ios/Select.framework/Select')
	mkdirSync(join(library, '..'), { recursive: true })
	writeFileSync(library, 'framework binary')
	writeFileSync(
		join(project, 'nativeplugins/lemonjk-FileSelect/package.json'),
		JSON.stringify({
			id: 'lemonjk-FileSelect',
			_dp_nativeplugin: {
				ios: {
					plugins: [{ name: 'lemonjk-FileSelect', type: 'module', class: 'FileSelect' }]
				}
			}
		})
	)
	const result = inspectUniAppPlugins(project, { platform: 'ios', resources })
	assert.equal(result.ready, true)
	assert.equal(
		result.nativePlugins[0].bundle.root,
		join(project, 'nativeplugins/lemonjk-FileSelect')
	)
})

test('拒绝未知平台及 uni-app x 项目', (t) => {
	const project = fixture(t)
	assert.throws(() => inspectUniAppPlugins(project, { platform: 'harmony' }), /android 或 ios/)
	writeFileSync(join(project, 'manifest.json'), '{"app-android":{}}')
	assert.throws(() => inspectUniAppPlugins(project, { platform: 'android' }), /缺少 app-plus/)
})

test('命令行预检会报告缺少的推送参数，使用相对工作目录也不需要开发工具', (t) => {
	const project = fixture(t)
	writeFileSync(
		join(project, 'manifest.json'),
		'{"appid":"__UNI__CHECK","app-plus":{"modules":{"Push":{}}}}'
	)
	const result = spawnSync(process.execPath, [resolve('packx.mjs'), '.', '--check-plugins'], {
		cwd: project,
		env: { ...process.env, TAO_PACKX_HOME: '.', HBUILDER_PATH: 'missing' },
		encoding: 'utf8'
	})
	assert.equal(result.status, 1)
	assert.match(result.stderr, /模块兼容性.*Android.*UniPush.*appid/)
	assert.match(stripVTControlCharacters(result.stdout), /阻断 1 项/)
})

test('模块兼容性按平台预检，风险打包不能跳过未适配的官方模块', (t) => {
	const project = fixture(t)
	for (const platform of ['android', 'ios']) {
		const source = { 'app-plus': { modules: { Unsupported: {}, Camera: {} } } }
		const report = previewUniAppPlugins(project, { platform, source })
		assert.equal(report.blocked, 1)
		assert.match(report.moduleIssues[0], /Unsupported/)
		const inspection = inspectUniAppPlugins(project, { platform, source })
		assert.throws(() => pluginsForBuild(inspection, true), /Unsupported/)
	}
	const source = { 'app-plus': { modules: { Contacts: {} } } }
	assert.equal(previewUniAppPlugins(project, { platform: 'ios', source }).blocked, 0)
	assert.equal(previewUniAppPlugins(project, { platform: 'android', source }).blocked, 1)
})

test('预检只读取当前平台的源码，加密 UTS 提醒不以旧资源为依据', (t) => {
	const project = fixture(t)
	const source = {
		'app-plus': {
			nativePlugins: {
				iosOnly: { __plugin_info__: { platforms: 'iOS', isCloud: true } }
			}
		}
	}
	for (const dir of [
		'uni_modules/scan/utssdk/app-android',
		'uni_modules/camera/utssdk/app-ios',
		'unpackage/resources/uni_modules/old/utssdk/app-android'
	]) {
		mkdirSync(join(project, dir), { recursive: true })
	}
	writeFileSync(join(project, 'uni_modules/scan/encrypt'), '')
	const android = previewUniAppPlugins(project, { platform: 'android', source })
	assert.equal(android.blocked, 0)
	assert.equal(android.warnings, 1)
	assert.deepEqual(android.uts, [{ id: 'scan', encrypted: true }])
	const ios = previewUniAppPlugins(project, { platform: 'ios', source })
	assert.equal(ios.blocked, 1)
	assert.equal(ios.plugins[0].cloud, true)
	assert.deepEqual(ios.uts, [{ id: 'camera', encrypted: false }])
})

test('导入校验 ID 和注册，副本按项目、AppID、平台及工作目录隔离', (t) => {
	const project = fixture(t)
	const id = 'lemonjk-FileSelect'
	const folder = join(project, 'offline')
	const workspace = join(project, 'work')
	const options = { id, folder, workspace, platform: 'android' }
	mkdirSync(join(folder, 'android'), { recursive: true })
	writeFileSync(join(folder, 'android/select.aar'), 'library')
	const entry = { name: 'wrong', type: 'module', class: 'FileSelect' }
	const pkg = { id: 'wrong', _dp_nativeplugin: { android: { plugins: [entry] } } }
	const save = () => writeFileSync(join(folder, 'package.json'), JSON.stringify(pkg))
	save()
	assert.throws(() => importUniAppPlugin(project, options), /ID 不匹配/)
	pkg.id = id
	save()
	assert.throws(() => importUniAppPlugin(project, options), /同名/)
	entry.name = id
	save()
	assert.throws(() => importUniAppPlugin(project, { ...options, id: 'unused' }), /未声明/)
	importUniAppPlugin(project, options)
	assert.throws(() => importUniAppPlugin(project, options), /先移除/)
	rmSync(folder, { recursive: true })
	assert.equal(existsSync(join(project, 'nativeplugins')), false)
	const inspection = inspectUniAppPlugins(project, options)
	assert.equal(inspection.ready, true)
	assert.equal(inspection.nativePlugins[0].imported, true)
	assert.equal(existsSync(inspection.nativePlugins[0].bundle.libraries[0]), true)
	assert.equal(previewUniAppPlugins(fixture(t), options).blocked, 1)
	assert.equal(previewUniAppPlugins(project, { ...options, platform: 'ios' }).blocked, 1)
	assert.equal(previewUniAppPlugins(project, { ...options, workspace: project }).blocked, 1)
	const source = { 'appid': 'another', 'app-plus': { nativePlugins: { [id]: {} } } }
	assert.equal(previewUniAppPlugins(project, { ...options, source }).blocked, 1)
})

test('普通项目按平台预检服务和参数，支持项目 Info.plist，配置错误不可跳过', (t) => {
	const project = fixture(t)
	const sdkConfigs = {
		geolocation: { amap: { __platform__: ['android'] } },
		payment: { weixin: { appid: 'wx' } }
	}
	const source = {
		'app-plus': {
			modules: { Geolocation: {}, Payment: {}, OAuth: {} },
			distribute: { sdkConfigs }
		}
	}
	const report = (platform) => previewUniAppPlugins(project, { source, platform }).moduleIssues
	assert.match(report('android')[0], /定位服务 amap/)
	assert.match(report('ios')[0], /UniversalLinks/)
	writeFileSync(
		join(project, 'Info.plist'),
		plist.build({ weixin: { appid: 'wx', UniversalLinks: 'https://example.test/' } })
	)
	assert.deepEqual(report('ios'), [])
	delete sdkConfigs.geolocation.amap
	sdkConfigs.payment.weixin.appid = ' '
	assert.match(report('android')[0], /appid/)
	sdkConfigs.payment.weixin.appid = 'wx'
	sdkConfigs.oauth = { weixin: { appid: 'other' } }
	for (const platform of ['android', 'ios']) {
		const inspection = inspectUniAppPlugins(project, { source, platform })
		assert.throws(() => pluginsForBuild(inspection, true), /一致/)
	}
	sdkConfigs.oauth = { univerify: {} }
	assert.match(report('android')[0], /GY_APP_ID/)
	assert.match(report('ios')[0], /一键登录/)
})

test('普通 Android 在预检时检查 SDK、离线插件依赖和 ABI', (t) => {
	const project = fixture(t)
	const android = { minSdkVersion: 0, targetSdkVersion: 34 }
	const id = 'select'
	const source = { 'app-plus': { distribute: { android }, nativePlugins: { [id]: {} } } }
	const dir = join(project, 'nativeplugins', id)
	mkdirSync(join(dir, 'android'), { recursive: true })
	writeFileSync(join(dir, 'android/select.jar'), '')
	const plugin = { plugins: [{ name: id, type: 'module', class: 'Select' }] }
	const report = () => {
		writeFileSync(
			join(dir, 'package.json'),
			JSON.stringify({ id, _dp_nativeplugin: { android: plugin } })
		)
		return previewUniAppPlugins(project, { source, platform: 'android' }).moduleIssues
	}
	assert.match(report()[0], /minSdkVersion/)
	android.minSdkVersion = '21'
	plugin.minSdkVersion = 35
	assert.match(report()[0], /select.*targetSdkVersion/)
	plugin.minSdkVersion = 26
	assert.match(report()[0], /select.*minSdkVersion 26.*manifest.json.*21/)
	delete android.minSdkVersion
	plugin.abis = ['x86']
	assert.match(report()[0], /select.*ABI/)
	plugin.abis = ['arm64-v8a']
	android.abiFilters = ['arm64-v8a', 'armeabi-v7a']
	assert.match(report()[0], /select.*abiFilters.*armeabi-v7a/)
	delete android.abiFilters
	plugin.dependencies = ['bad dependency']
	assert.match(report()[0], /select.*Maven/)
	plugin.dependencies = [
		{ source: "implementation('example:lib:1.0', { exclude group: 'example', module: 'dup' })" }
	]
	plugin.repositories = ['http://repo.test']
	assert.match(report()[0], /HTTPS/)
	plugin.repositories = ['https://repo.test']
	assert.deepEqual(report(), [])
	const { modulePlan } = inspectUniAppPlugins(project, { source, platform: 'android' })
	assert.equal(modulePlan.settings.minSdk, 26)
	assert.deepEqual(modulePlan.repositories, ['https://repo.test'])
	assert.deepEqual(modulePlan.maven, [
		{ coordinate: 'example:lib:1.0', excludes: [{ group: 'example', module: 'dup' }] }
	])
	plugin.dependencies[0].source = "implementation('example:lib:1.0') { arbitraryCode() }"
	assert.match(report()[0], /exclude/)
})

test('普通项目推送缺参数或渠道配置不完整时不能风险打包，iOS 只使用共用的个推参数', (t) => {
	const project = fixture(t)
	const unipush = { appid: 'test', appkey: 'dev' }
	const source = {
		'app-plus': { modules: { Push: {} }, distribute: { sdkConfigs: { push: { unipush } } } }
	}
	for (const platform of ['ios', 'android']) {
		const inspect = () => inspectUniAppPlugins(project, { source, platform })
		assert.throws(() => pluginsForBuild(inspect(), true), /appsecret/)
		unipush.appsecret = 'test'
		assert.equal(inspect().ready, true)
		unipush.fcm = {}
		if (platform === 'android') {
			assert.throws(() => pluginsForBuild(inspect(), true), /FCM.*google-services/)
			unipush.mi = {}
			assert.throws(() => pluginsForBuild(inspect(), true), /不能同时/)
			delete unipush.mi
		} else {
			assert.deepEqual(inspect().modulePlan.info.getui, {
				appid: 'test',
				appkey: 'dev',
				appsecret: 'test'
			})
			source['app-plus'].distribute.sdkConfigs.push.fcm = {}
			assert.throws(() => pluginsForBuild(inspect(), true), /FCM/)
			delete source['app-plus'].distribute.sdkConfigs.push.fcm
		}
		delete unipush.fcm
		delete unipush.appsecret
	}
})
