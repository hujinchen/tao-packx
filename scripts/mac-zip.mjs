// Windows 不能用 electron-builder 制作 DMG。直接在 ZIP 内处理官方 .app，保留 Unix 权限和符号链接。
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { getRawHeader } from '@electron/asar'
import { downloadArtifact } from '@electron/get'
import { Resvg } from '@resvg/resvg-js'
import Zip from 'adm-zip'
import plist from 'plist'

const { version, devDependencies } = JSON.parse(readFileSync('package.json'))
const electron = devDependencies.electron
const checksums = JSON.parse(readFileSync('node_modules/electron/checksums.json'))
const resources = 'dist/win-unpacked/resources'
const asar = join(resources, 'app.asar')
if (!existsSync(asar)) throw new Error('先运行 npm run dist:win 生成应用资源')
const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const hash = sha256(getRawHeader(asar).headerString)
function chunk(type, data) {
	const header = Buffer.alloc(8)
	header.write(type)
	header.writeUInt32BE(data.length + 8, 4)
	return Buffer.concat([header, data])
}
const logo = readFileSync('desktop/logo.svg')
const icon = chunk(
	'icns',
	Buffer.concat(
		[128, 256, 512, 1024].map((width, i) =>
			chunk(
				['ic07', 'ic08', 'ic09', 'ic10'][i],
				new Resvg(logo, { fitTo: { mode: 'width', value: width } }).render().asPng()
			)
		)
	)
)

for (const arch of ['x64', 'arm64']) {
	const name = 'electron-v' + electron + '-darwin-' + arch + '.zip'
	const cache = join('.local/downloads', name)
	const file = existsSync(cache)
		? cache
		: await downloadArtifact({
				version: electron,
				platform: 'darwin',
				arch,
				artifactName: 'electron',
				checksums
			})
	const bytes = readFileSync(file)
	if (sha256(bytes) !== checksums[name]) throw new Error(name + ' 校验失败')
	const zip = new Zip(bytes)
	const base = 'Electron.app/Contents/Resources/'
	zip.deleteFile(base + 'default_app.asar')
	zip.updateFile(base + 'electron.icns', icon)
	zip.addFile(base + 'app.asar', readFileSync(asar))
	for (const path of readdirSync(join(resources, 'engine'), {
		recursive: true,
		withFileTypes: true
	})) {
		if (!path.isFile()) continue
		const source = join(path.parentPath, path.name)
		const relative = source.slice(join(resources, 'engine').length + 1).replaceAll('\\', '/')
		zip.addFile(base + 'engine/' + relative, readFileSync(source))
	}
	for (const item of zip.getEntries()) {
		const path = item.entryName
		if (!path.includes('/')) {
			item.entryName = 'Tao PackX.app/Contents/Resources/' + path
			continue
		}
		if (path.endsWith('.app/Contents/Info.plist')) {
			const info = plist.parse(item.getData().toString())
			const title = info.CFBundleName.replace('Electron', 'Tao PackX')
			info.CFBundleName = info.CFBundleDisplayName = info.CFBundleExecutable = title
			info.CFBundleIdentifier =
				'dev.taopackx.desktop' +
				title
					.slice('Tao PackX'.length)
					.replaceAll(' ', '.')
					.replace(/[()]/g, '')
					.toLowerCase()
			info.CFBundleVersion = info.CFBundleShortVersionString = version
			if (title === 'Tao PackX') {
				info.ElectronAsarIntegrity = { 'Resources/app.asar': { algorithm: 'SHA256', hash } }
				info.LSApplicationCategoryType = 'public.app-category.developer-tools'
			}
			item.setData(Buffer.from(plist.build(info)))
		}
		item.entryName = path
			.replace(/^Electron\.app\//, 'Tao PackX.app/')
			.replaceAll('Electron Helper', 'Tao PackX Helper')
			.replace(/MacOS\/Electron$/, 'MacOS/Tao PackX')
	}
	const target = 'dist/TaoPackX-' + version + '-mac-' + arch + '.zip'
	zip.writeZip(target)
	console.log(target)
}
