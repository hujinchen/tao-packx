import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
	createReadStream,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { runtimeVersion } from './project.mjs'
import { extractArchive } from './platform.mjs'

// 保存已验证的官方发布记录，官网转入网盘历史版本后仍可使用原直链。
const releases = {
	'5.38.2026112503-alpha': {
		android: [
			'Android-uni-app-x-vapor-SDK@101542-5.38.zip',
			'd5a8cc77137efa24eb358bd09d440242a53a23be165d7d1239c44998b77f8f63'
		],
		ios: [
			'UniAppXSDK-iOS-Vapor@5.38.zip',
			'a7cd52f5d248fce856575bbcaf9a009821cea152f6823658b1ac12b7f1cd5d8b'
		]
	},
	'5.39.2026120809': {
		android: [
			'Android-uni-app-x-vapor-SDK@101617-5.39.zip',
			'615bf09d2b0810cd016211a877f38680282f6a2ff6a2ed887b779d6c05b584f4'
		],
		ios: [
			'UniAppXSDK-iOS-Vapor@5.39.zip',
			'a5b46752740c58dbee82e71b6fe9db66cc3df5843e9396589dffdeb688e77a43'
		]
	}
}
const base = 'https://web-ext-storage.dcloud.net.cn/uni-app-x/sdk/'
const paths = { android: 'Android-Vapor/', ios: 'iOS-Vapor/' }

function matchesArchive(file, target, version) {
	const runtime = runtimeVersion(version)
	return target === 'android'
		? /^Android-uni-app-x-vapor-SDK@\d+-(\d+\.\d+)\.zip$/.exec(file)?.[1] === runtime
		: file === 'UniAppXSDK-iOS-Vapor@' + runtime + '.zip'
}

export function officialArchive(html, target, version) {
	const heading = html.split(/<h[23]\b[^>]*>/i).find(
		(section) =>
			section
				.split(/<\/h[23]>/i)[0]
				.replace(/<[^>]+>/g, '')
				.replace(/^\s*#/, '')
				.trim() === version
	)
	const prefix = base + paths[target]
	for (const [, url] of heading?.matchAll(/href=["']([^"']+)["']/g) ?? []) {
		if (!url.startsWith(prefix)) continue
		const file = decodeURIComponent(url.slice(prefix.length))
		if (matchesArchive(file, target, version)) return file
	}
}

export function vaporSdk(local, target, version) {
	const folder = join(local, 'vapor-sdk', target, version)
	const ios = target === 'ios'
	let root = folder
	if (version === '5.38.2026112503-alpha' && !existsSync(folder))
		root = ios
			? join(local, 'ios-sdk/uni-app-x-sdk-vapor-ios/SDK')
			: join(local, releases[version].android[0].slice(0, -4))
	const plugins = join(root, 'plugins')
	const jars = !ios && existsSync(plugins) ? readdirSync(plugins) : []
	const ready = ios
		? ['ExtApiSrc/UTSOC.mm', 'libs/DCloudUniappRuntime.xcframework/Info.plist'].every((p) =>
				existsSync(join(root, p))
			)
		: existsSync(join(root, 'SDK/libs/app-runtime-release.aar')) &&
			[
				'auto-register-gradle-plugin-',
				'uts-kotlin-gradle-plugin-',
				'uts-kotlin-compiler-plugin-',
				'auto-register-processor-'
			].every((prefix) =>
				jars.some((file) => file.startsWith(prefix) && file.endsWith('.jar'))
			)
	return { root, ready: ready && !existsSync(folder + '.packx-installing'), folder }
}

export async function digest(file) {
	const hash = createHash('sha256')
	for await (const chunk of createReadStream(file)) hash.update(chunk)
	return hash.digest('hex')
}

export function download(url, zip) {
	execFileSync(
		'curl',
		[
			'-fsSL',
			'--proto',
			'=https',
			'--retry',
			'2',
			'--connect-timeout',
			'20',
			'--speed-limit',
			'1024',
			'--speed-time',
			'40',
			'-o',
			zip,
			url
		],
		{ stdio: 'inherit', windowsHide: true }
	)
}

export async function ensureVaporSdk(local, target, version) {
	const { root, ready, folder } = vaporSdk(local, target, version)
	if (ready) {
		console.log('复用 Vapor SDK', target, version)
		return root
	}
	const cache = join(local, 'downloads', target, version)
	const record = join(cache, 'sdk.json')
	let [name, expected] = releases[version]?.[target] ?? []
	if (!name && existsSync(record)) {
		const saved = JSON.parse(readFileSync(record, 'utf8'))
		if (matchesArchive(saved.name, target, version)) {
			name = saved.name
			expected = saved.sha256
		}
	}
	if (!name) {
		const page = 'https://doc.dcloud.net.cn/uni-app-x/native/download/' + target + '.html'
		console.log('查询 DCloud Vapor SDK', version, page)
		const response = await fetch(page, { signal: AbortSignal.timeout(20000) }).catch(
			(error) => {
				throw new Error('查询 DCloud 版本失败，请检查网络：' + error.message)
			}
		)
		if (!response.ok) throw new Error('查询 DCloud 版本失败 HTTP ' + response.status)
		name = officialArchive(await response.text(), target, version)
		if (!name)
			throw new Error(
				'官方页面未找到 ' +
					version +
					' 对应的 ' +
					target +
					' Vapor SDK 直链，请核对 ' +
					page +
					'。不会改用其他版本。'
			)
	}
	mkdirSync(cache, { recursive: true })
	const legacy = join(local, 'downloads', name)
	let zip = join(cache, name)
	if (
		releases[version] &&
		!existsSync(zip) &&
		existsSync(legacy) &&
		(await digest(legacy)) === expected
	)
		zip = legacy
	if (zip !== legacy && (!existsSync(zip) || !expected || (await digest(zip)) !== expected)) {
		console.log('下载 Vapor SDK', version, name)
		download(base + paths[target] + name, zip)
		const actual = await digest(zip)
		if (expected && actual !== expected) throw new Error(name + ' SHA-256 校验失败，已停止解压')
		if (!expected) expected = actual
	}
	console.log('安装 Vapor SDK', target, version)
	const ios = target === 'ios'
	const entry = ios ? 'uni-app-x-sdk-vapor-ios/SDK' : name.slice(0, -4)
	extractArchive(zip, folder, ios ? 2 : 1, entry)
	if (!vaporSdk(local, target, version).ready)
		throw new Error('Vapor SDK ' + version + ' 缺少运行库或构建插件，请核对原生模板兼容性')
	if (!releases[version]) writeFileSync(record, JSON.stringify({ name, sha256: expected }))
	return folder
}
