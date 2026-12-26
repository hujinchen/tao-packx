import { existsSync, lstatSync, readdirSync } from 'node:fs'
import { opendir, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'

const builds = {
	'': 'Vapor Android',
	'android-uniapp': '普通 Android',
	'ios': 'Vapor iOS',
	'ios-base': 'Vapor iOS 基座',
	'ios-uniapp': '普通 iOS',
	'ios-uniapp-base': '普通 iOS 基座'
}

const archives = [
	/^jdk21\.zip$/,
	/^microsoft-jdk-[\d.-]+-macos-(x64|aarch64)\.tar\.gz$/,
	/^gradle-[\d.]+-bin\.zip$/,
	/^platform-\d+_r\d+\.zip$/,
	/^platform-tools(?:_r[\d.]+-darwin|-windows)\.zip$/,
	/^build-tools_r[\d.]+_(macosx|windows)\.zip$/,
	/^Android-uni-app-x-vapor-SDK@\d+-\d+\.\d+\.zip$/,
	/^UniAppXSDK-iOS-Vapor@\d+\.\d+\.zip$/
]

function directories(dir) {
	return readdirSync(dir, { withFileTypes: true })
		.filter((e) => e.isDirectory())
		.map((e) => e.name)
}

function buildItems(root) {
	const items = []
	for (const [kind, label] of Object.entries(builds)) {
		const base = join(root, kind)
		if (!lstatSync(base, { throwIfNoEntry: false })?.isDirectory()) continue
		for (const pkg of directories(base)) {
			if (!/^[\w-]+(?:\.[\w-]+)+$/.test(pkg)) continue
			const dir = join(base, pkg)
			let paths
			if (kind.startsWith('ios')) {
				const project = kind.includes('uniapp') ? 'HBuilder-Hello' : 'PackX.xcodeproj'
				if (!existsSync(join(dir, project))) continue
				paths = [dir]
			} else {
				paths = directories(dir)
					.filter((name) => /^(test|signed)(-risk)?(-base)?$/.test(name))
					.map((name) => join(dir, name))
					.filter((path) => existsSync(join(path, 'native/native.json')))
				if (!paths.length) continue
			}
			items.push({ id: relative(root, dir), label: label + ' · ' + pkg, paths })
		}
	}
	return items
}

// 只列出打包引擎生成的目录和压缩包，清理时在主进程重新匹配条目。
export function cacheItems(home) {
	const local = join(home, '.local')
	const items = []
	if (!lstatSync(local, { throwIfNoEntry: false })?.isDirectory()) return items
	const downloads = []
	const tools = []
	for (const name of directories(local)) {
		const path = join(local, name)
		if (name === 'build') items.push(...buildItems(path))
		else if (name === 'downloads') {
			for (const file of readdirSync(path, { recursive: true, withFileTypes: true })) {
				if (file.isFile() && archives.some((pattern) => pattern.test(file.name)))
					downloads.push(join(file.parentPath, file.name))
			}
		} else if (name === 'gradle-home') items.push({ label: 'Gradle 依赖与缓存', paths: [path] })
		else if (
			/^(?:jdk21|gradle-\d|android-sdk|ios-sdk|uniapp-sdk|vapor-sdk|Android-uni-app-x-vapor-SDK@)/.test(
				name
			)
		)
			tools.push(path)
	}
	if (downloads.length)
		items.push({ id: 'downloads', label: '已下载的工具链和 SDK 压缩包', paths: downloads })
	if (tools.length) items.push({ label: '已安装的工具链与 SDK', paths: tools })
	return items
}

export async function cacheUsage(home) {
	return Promise.all(
		cacheItems(home).map(async ({ id, label, paths }) => {
			let bytes = 0
			for (const path of paths) {
				if (id === 'downloads') bytes += (await stat(path)).size
				else
					for await (const entry of await opendir(path, { recursive: true })) {
						if (entry.isFile())
							bytes += (await stat(join(entry.parentPath, entry.name))).size
					}
			}
			return { id, label, bytes }
		})
	)
}
