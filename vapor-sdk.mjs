import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
	createReadStream,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	statSync,
	writeFileSync
} from 'node:fs'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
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
	},
	'5.42.2026123009-alpha': {
		android: [
			'Android-uni-app-x-vapor-SDK@101760-5.42.zip',
			'9d8b8dce8a6066e4e62648b8adbc6d5dca3eb216d0f4b84a783ebda489f3e284'
		],
		ios: [
			'UniAppXSDK-iOS-Vapor@5.42.zip',
			'04dea3d041e2b543005dee720a4c57623a4eee231603f7bf15e5cd58c42735ad'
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

async function runCurl(url, zip, mirror) {
	const name = basename(zip)
	const previous = statSync(zip, { throwIfNoEntry: false })?.mtimeMs
	const child = spawn(
		'curl',
		[
			'-fsSL',
			...(process.send ? ['--dump-header', '-'] : []),
			'--proto',
			'=https',
			'--retry',
			mirror ? '0' : '2',
			'--connect-timeout',
			mirror ? '6' : '20',
			'--speed-limit',
			mirror ? '65536' : '1024',
			'--speed-time',
			mirror ? '15' : '40',
			'-o',
			zip,
			url
		],
		{ stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true }
	)
	if (process.send) {
		let total = 0
		let success = false
		// curl 会依次输出各次响应头，不能把重定向页的大小当作文件大小。
		createInterface({ input: child.stdout }).on('line', (line) => {
			if (line.startsWith('HTTP/')) {
				success = /^HTTP\/\S+ 2\d\d\b/.test(line)
				total = 0
			}
			const length = /^content-length:\s*(\d+)/i.exec(line)
			if (success && length) total = Number(length[1])
		})
		process.send({ download: { name, received: 0, total } })
		const timer = setInterval(() => {
			const file = statSync(zip, { throwIfNoEntry: false })
			const received = file && file.mtimeMs !== previous ? file.size : 0
			process.send({ download: { name, received, total } })
		}, 300)
		// 桌面主进程退出时，停止本次下载，避免重启后两个 curl 同时写入缓存。
		const stop = () => {
			clearInterval(timer)
			child.kill()
		}
		process.once('disconnect', stop)
		child.once('close', () => {
			process.off('disconnect', stop)
			clearInterval(timer)
			if (process.connected) process.send({ download: null })
		})
	}
	const [code] = await once(child, 'close')
	if (code === null) throw new Error(name + ' 下载已中断')
	if (code === 23) throw new Error(name + ' 写入失败，请检查磁盘空间和目录权限')
	return code
}

export async function download(sources, zip, expected) {
	const name = basename(zip)
	const urls = Array.isArray(sources) ? sources : [sources]
	for (const url of urls) {
		const mirror = url !== urls.at(-1)
		console.log('下载', name, new URL(url).hostname)
		const code = await runCurl(url, zip, mirror)
		if (code === 0) {
			const actual = await digest(zip)
			if (!expected || actual === expected) return actual
		}
		const reason = code ? '下载失败，curl 退出码 ' + code : 'SHA-256 校验失败'
		if (!mirror) throw new Error(name + ' ' + reason + '，已停止解压')
		console.warn(reason + '，切换下载源')
	}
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
		expected = await download(base + paths[target] + name, zip, expected)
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
