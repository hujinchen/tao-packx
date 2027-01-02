import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import AdmZip from 'adm-zip'
import { permissionOrigins, comparePackages, inspectPackage, releaseCheck } from '../report.mjs'

test('从 APK 读取实际资源和注册，只记录摘要与名称，版本不一致时停止', async (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'packx-report-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const file = join(dir, 'demo.apk')
	const zip = new AdmZip()
	const base = 'assets/apps/demo/www/'
	zip.addFile(
		base + 'manifest.json',
		Buffer.from(
			JSON.stringify({
				id: 'demo',
				version: { code: 7, name: '1.0' },
				plus: { 'uni-app': { compilerVersion: '5.39' }, 'key': 'PRIVATE' },
				permissions: { Payment: {} }
			})
		)
	)
	zip.addFile(base + 'app-service.js', Buffer.from('PRIVATE'))
	zip.addFile('lib/arm64-v8a/libdemo.so', Buffer.from('native'))
	zip.addFile('assets/data/dcloud_control.xml', Buffer.from('<app appid="demo"/>'))
	zip.addFile(
		'assets/data/dcloud_properties.xml',
		Buffer.from(
			'<features><feature name="Payment"><module name="AliPay"/></feature></features>'
		)
	)
	zip.writeZip(file)
	const evidence = {
		signature: 'Signer #1 certificate SHA-256 digest: ' + 'ab'.repeat(32),
		xmltree: 'E: meta-data (line=3)\n  A: android:value(0x2)="PRIVATE"',
		badging:
			"package: name='com.demo' versionCode='7' versionName='1.0'\nuses-permission: name='android.permission.CAMERA'",
		build: dir,
		native: { libraries: [join(dir, 'demo.aar')], placeholders: { key: 'PRIVATE' } }
	}
	const r = await inspectPackage(file, evidence)
	assert.deepEqual(r.facts.submodules, ['Payment/AliPay'])
	assert.deepEqual(r.facts.abis, ['arm64-v8a'])
	assert.deepEqual(r.libraries, ['demo.aar'])
	assert.match(r.facts.resources['app-service.js'], /^[\da-f]{64}$/)
	assert.doesNotMatch(JSON.stringify(r), /PRIVATE|packx-report-/)
	evidence.badging = evidence.badging.replace("versionCode='7'", "versionCode='8'")
	await assert.rejects(inspectPackage(file, evidence), /版本/)
})

test('Vapor 云包不带模块清单时保留未知状态，报告区分运行文件和项目字节码', async (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'packx-report-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const file = join(dir, 'demo.apk')
	const zip = new AdmZip()
	const base = 'assets/apps/demo/www/'
	const manifest = {
		'id': 'demo',
		'version': { code: 7, name: '1.0' },
		'uni-app-x': { vapor: true, compilerVersion: '5.39' }
	}
	const snapshot = 'assets/uni-app-x-framework-vapor-arm64.snapshot'
	zip.addFile(base + 'manifest.json', Buffer.from(JSON.stringify(manifest)))
	zip.addFile(snapshot, Buffer.from('snapshot'))
	zip.addFile('lib/arm64-v8a/libdemo.so', Buffer.alloc(512))
	const evidence = {
		signature: 'Signer #1 certificate SHA-256 digest: ' + 'ab'.repeat(32),
		xmltree: '',
		badging: "package: name='com.demo' versionCode='7' versionName='1.0'"
	}
	zip.writeZip(file)
	await assert.rejects(inspectPackage(file, evidence), /字节码/)
	zip.addFile(base + 'bytes/app.bytes', Buffer.from('app'))
	zip.writeZip(file)
	const { facts } = await inspectPackage(file, evidence)
	assert.equal(facts.modules, null)
	assert.equal(facts.bytecode, 1)
	assert.equal(facts.compressedNativeLibraries, 1)
	assert.deepEqual(facts.runtimeAssets, [snapshot])
})

test('权限只列出成品中的来源，保留共同声明，忽略被拒绝的库与绝对路径', () => {
	const origins = permissionOrigins(
		['android.permission.CAMERA', 'other'],
		{
			'android.permission.CAMERA': 'Camera'
		},
		`uses-permission#android.permission.CAMERA
ADDED from /private/project/native/AndroidManifest.xml:1
MERGED from [photo.aar] /private/file:2
MERGED from [photo.aar] /private/file:3
REJECTED from [other.aar] /private/file:4
uses-permission#removed
ADDED from [demo:sdk:1.0] /private/file:5
uses-permission-sdk-23#other
ADDED from [demo:app:2.0] C:\\work\\file:6`
	)
	assert.deepEqual(origins, {
		'android.permission.CAMERA': ['Camera', 'photo.aar'],
		'other': ['demo:app:2.0']
	})
})

test('云包比较先校验配对，区分增减项和同名文件内容变化，涵盖 Vapor 字节码', () => {
	const identity = {
		platform: 'android',
		type: 'Vapor',
		appid: 'demo',
		identifier: 'com.app',
		code: '1',
		version: '1.0',
		compiler: '5.39'
	}
	const cloud = {
		identity,
		facts: { permissions: ['a'], resources: { 'bytes/Main': 'a', 'app.js': 'same' } }
	}
	const local = {
		identity,
		facts: {
			permissions: ['b'],
			resources: { 'bytes/Main': 'b', 'app.js': 'same', 'extra': 'hash' }
		}
	}
	const diff = comparePackages(local, cloud)
	assert.deepEqual(diff.permissions, { localOnly: ['b'], cloudOnly: ['a'] })
	assert.deepEqual(diff.resources, {
		localOnly: ['extra'],
		cloudOnly: [],
		changed: ['bytes/Main']
	})
	assert.throws(
		() => comparePackages(local, { ...cloud, identity: { ...identity, compiler: '5.38' } }),
		/compiler/
	)
})

test('发布前检查区分风险包、调试基座、签名、权限和历史版本，不将开发签名视为商店包', () => {
	const android = {
		identity: { platform: 'android', code: '7' },
		facts: { icon: true, permissions: ['android.permission.QUERY_ALL_PACKAGES'] },
		signing: 'signed',
		skipped: []
	}
	assert.equal(releaseCheck(android, 6).status, '提醒')
	assert.equal(
		releaseCheck({ ...android, facts: { ...android.facts, permissions: [] } }, 6).status,
		'通过'
	)
	for (const item of [
		{ signing: 'test' },
		{ skipped: ['missing'] },
		{ facts: { ...android.facts, debugBase: true } }
	])
		assert.equal(releaseCheck({ ...android, ...item }).status, '阻断')
	assert.match(releaseCheck(android, 7).blocks.join(), /版本/)
	const ios = {
		identity: { platform: 'ios', code: '8' },
		facts: {
			icon: true,
			getTaskAllow: true,
			privacyFiles: [],
			modules: ['Camera'],
			usageDescriptions: []
		},
		signing: 'debugging',
		skipped: []
	}
	const result = releaseCheck(ios)
	assert.equal(result.status, '阻断')
	assert.match(result.blocks.join(), /NSCameraUsageDescription/)
	assert.match(result.warnings.join(), /PrivacyInfo/)
	const vapor = releaseCheck({
		...ios,
		facts: { ...ios.facts, modules: null },
		modules: ['uni-media'],
		unsupportedModules: ['uni-ad']
	})
	assert.match(vapor.blocks.join(), /NSPhotoLibraryUsageDescription/)
	assert.match(vapor.warnings.join(), /uni-ad/)
	const services = releaseCheck({
		...ios,
		facts: { ...ios.facts, modules: null },
		modules: ['uni-facialVerify', 'uni-push']
	})
	assert.match(services.blocks.join(), /NSCameraUsageDescription/)
	assert.match(services.blocks.join(), /NSUserNotificationsUsageDescription/)
	assert.doesNotMatch(services.blocks.join(), /NSMicrophoneUsageDescription/)
})
