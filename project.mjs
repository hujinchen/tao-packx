import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'jsonc-parser'

export const sdkVersion = '5.38.2026112503-alpha'

export function projectInfo(dir) {
	const data = parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
	const android = data?.['app-android']?.distribute
	const ios = data?.['app-ios']?.distribute
	const tao =
		data?.appid === '__UNI__A944F1E' && existsSync(join(dir, 'static/image/tao-logo.png'))
	const id = data?.appid?.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase()
	return {
		name: data?.name,
		version: data?.versionName,
		packageName:
			android?.packagename ||
			android?.packageName ||
			(tao ? 'dev.taopackx.taounix' : id ? 'dev.taopackx.app' + id : ''),
		bundle: ios?.bundleId || ios?.bundleid || '',
		tao
	}
}

export function validatePackage(name) {
	if (!/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(name ?? '')) {
		throw new Error('请用 --package 指定 Android 包名，例如 dev.taopackx.demo')
	}
}

export function readExport(project, start, platform = 'android') {
	const label = platform === 'ios' ? 'iOS' : 'Android'
	const dir = join(project, 'unpackage/resources/app-' + platform)
	if (!existsSync(dir)) throw new Error('HBuilder V 没有导出 ' + label + ' 资源')
	const candidates = readdirSync(dir).filter((name) => {
		const file = join(dir, name, 'www/manifest.json')
		return existsSync(file) && statSync(file).mtimeMs >= start
	})
	if (candidates.length !== 1) throw new Error('未找到本次唯一的发行资源，已停止，避免使用旧包。')
	const resources = join(dir, candidates[0])
	const www = join(resources, 'www')
	const m = JSON.parse(readFileSync(join(www, 'manifest.json'), 'utf8'))
	if (m.id !== candidates[0] || !/^[\w.-]+$/.test(m.id))
		throw new Error('导出的 AppID 与资源目录不一致')
	const x = m['uni-app-x']
	if (
		!x?.vapor ||
		x.compilerVersion !== '5.38' ||
		!existsSync(join(www, 'bytes')) ||
		!existsSync(join(www, 'app-service.js'))
	)
		throw new Error('当前模板仅支持 uni-app x 5.38 ' + label + ' Vapor 字节码项目')
	return { resources, manifest: m }
}

export function verifyApk(badging, entries, manifest, packageName, native = {}) {
	const required = ['app-service.js', 'app-config.js', 'manifest.json', 'bytes/']
	const base = 'assets/apps/' + manifest.id + '/www/'
	const abis = native.abis ??
		manifest['app-android'].distribute.abiFilters ?? ['arm64-v8a', 'armeabi-v7a']
	if (
		!badging.includes(
			"package: name='" + packageName + "' versionCode='" + manifest.version.code + "'"
		) ||
		!badging.includes("launchable-activity: name='io.dcloud.uniappxv.UniAppActivity'") ||
		badging.includes('application-debuggable') ||
		(!native.phoneState && badging.includes("name='android.permission.READ_PHONE_STATE'")) ||
		native.soFiles?.some((path) => !entries.includes('lib/' + path)) ||
		required.some((name) => !entries.includes(base + name)) ||
		abis.some((abi) => !entries.includes('lib/' + abi + '/libuniappx.so'))
	) {
		throw new Error('APK 校验失败，请检查包名、版本、启动页、发行资源与 ABI。')
	}
}
