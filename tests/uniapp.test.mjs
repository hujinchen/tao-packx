import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builder, host } from '../platform.mjs'
import { projectInfo, projectManifest, sdkDirectory, sdkVersion, uniAppSdk } from '../project.mjs'

function put(file, value = '') {
	mkdirSync(join(file, '..'), { recursive: true })
	writeFileSync(file, value)
}

test('识别普通 uni-app、JSONC manifest 和两种开发工具', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tao-packx-uniapp-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const project = join(root, 'project')
	put(
		join(project, 'manifest.json'),
		'{// comment\n"appid":"__UNI__classic","name":"Vue 示例","versionName":"1.0.0","app-plus":{"distribute":{"android":{"packagename":"com.example.classic"}}},}'
	)
	assert.equal(projectManifest(project).appid, '__UNI__classic')
	assert.equal(projectInfo(project).projectType, 'uni-app')
	assert.equal(projectInfo(project).packageName, 'com.example.classic')

	const hv = join(root, 'HBuilderV')
	put(
		join(hv, 'resources/app/product.json'),
		JSON.stringify({ nameShort: 'HBuilderV', hbuilderxVersion: sdkVersion })
	)
	put(join(hv, 'HBuilderV.exe'))
	assert.equal(builder(hv, host('win32'), 'uni-app-x').kind, 'HBuilder V')

	const hx = join(root, 'HBuilderX')
	put(join(hx, 'plugins/about/package.json'), JSON.stringify({ version: sdkVersion }))
	put(join(hx, 'cli.exe'))
	assert.equal(builder(hx, host('win32'), 'uni-app').kind, 'HBuilderX')
	assert.throws(() => builder(hv, host('win32'), 'uni-app'), /普通 uni-app 请使用 HBuilderX/)
})

test('传统 Android 和 iOS SDK 必须是完整且匹配的版本', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tao-packx-sdk-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const android = join(root, 'android-5.38.2026112503-alpha')
	put(join(android, 'Readme.txt'), 'HBuilderX 5.38.2026112503-alpha')
	put(join(android, 'SDK/libs/lib.5plus.base-release.aar'))
	put(join(android, 'SDK/libs/uniapp-v8-release.aar'))
	put(join(android, 'SDK/assets/data/dcloud_properties.xml'))
	put(join(android, 'SDK/assets/data/dcloud_control.xml'), '<dcloud_control/>')
	assert.equal(uniAppSdk(android, 'android', sdkVersion), android)
	const ios = join(root, 'ios-5.38.2026112503-alpha')
	put(join(ios, 'Readme.txt'), 'HBuilderX 5.38.2026112503-alpha')
	put(join(ios, 'SDK/placeholder'))
	put(join(ios, 'HBuilder-Hello/Podfile'))
	put(join(ios, 'uniapp.podspec'))
	assert.equal(uniAppSdk(ios, 'ios', sdkVersion), ios)
	assert.equal(
		sdkDirectory(root, 'ios', sdkVersion),
		join(root, '.local/uniapp-sdk/ios', sdkVersion, 'SDK')
	)
	assert.throws(() => uniAppSdk(android, 'android', '5.39.2026120809'), /不匹配/)
})
