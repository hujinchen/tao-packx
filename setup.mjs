import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { host, toolchain } from './platform.mjs'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { platform: { type: 'string', default: 'android' } } })
if (!['android', 'ios'].includes(values.platform))
	throw new Error('--platform 只支持 android 或 ios')
if (values.platform === 'ios') {
	const { setupIos } = await import('./ios.mjs')
	await setupIos(process.env.TAO_PACKX_HOME || import.meta.dirname)
} else {
	const local = join(process.env.TAO_PACKX_HOME || import.meta.dirname, '.local')
	const { mac, exe } = host()
	const { jdkFiles, gradleFiles } = toolchain(local)
	const jdkFolder = mac ? 'jdk21-' + process.arch : 'jdk21'
	const jdkEntries = jdkFiles.map((file) => relative(join(local, jdkFolder), file))
	const cpu = process.arch === 'arm64' ? 'aarch64' : 'x64'
	const archive = 'microsoft-jdk-21.0.13.1-1-macos-' + cpu + '.tar.gz'
	const buildTools = mac ? 'build-tools_r36_macosx.zip' : 'build-tools_r36_windows.zip'
	const platformTools = 'platform-tools_r37.0.3-' + (mac ? 'darwin' : 'win') + '.zip'
	const google = 'https://dl.google.com/android/repository/'
	const packages = [
		mac
			? [
					archive,
					'https://aka.ms/download-jdk/' + archive,
					cpu === 'x64'
						? 'C7294AFBF4747CAA23845CF375A1D86A83A586F751C801C362CFFF3780D755A6'
						: 'DFDDE2116C13F8F6674D595753E70095F42085BF243195923E2E09D4C6CB06B8',
					jdkFolder,
					jdkEntries
				]
			: [
					'jdk21.zip',
					'https://aka.ms/download-jdk/microsoft-jdk-21.0.13.1-1-windows-x64.zip',
					'206E1FFF36E6651CF3317901F185B66E755B4A4CBAC916260B3595444DEB5452',
					jdkFolder,
					jdkEntries,
					1
				],
		[
			'gradle-9.2.1-bin.zip',
			'https://services.gradle.org/distributions/gradle-9.2.1-bin.zip',
			'72F44C9F8EBCB1AF43838F45EE5C4AA9C5444898B3468AB3F4AF7B6076C5BC3F',
			'.',
			gradleFiles.map((file) => relative(local, file))
		],
		[
			'platform-36_r02.zip',
			google + 'platform-36_r02.zip',
			'37607369A28C5B640B3A7998868D45898EBCB777565A0E85F9ACF36F29631D2E',
			'android-sdk/platforms',
			'android-36/android.jar'
		],
		[
			buildTools,
			google + buildTools,
			mac
				? '04E7F3A72044DE4926FA038FA0E251A37BBA1E1C3FB8BEAB6F8401BFD9EB4BF3'
				: 'AA1095CB14D83E483818A748A2C06FAAEB8E601561B06A356A119A1B2CA280D3',
			'android-sdk/build-tools/36.0.0',
			['aapt' + exe, 'aapt2' + exe, 'zipalign' + exe, 'lib/apksigner.jar'],
			1
		],
		[
			mac ? platformTools : 'platform-tools-windows.zip',
			google + platformTools,
			mac
				? 'DF21339B9371FEF9B19264404338DC686F59A88A1DCE634B963DA344909001D6'
				: '89D108360A3BF2924D3BEA837239EDACCC22FD6FF5BEFD3787C4348A9FE4F09D',
			'android-sdk',
			'platform-tools/adb' + exe
		],
		[
			'Android-uni-app-x-vapor-SDK@101542-5.38.zip',
			'https://web-ext-storage.dcloud.net.cn/uni-app-x/sdk/Android-Vapor/Android-uni-app-x-vapor-SDK@101542-5.38.zip',
			'D5A8CC77137EFA24EB358BD09D440242A53A23BE165D7D1239C44998B77F8F63',
			'.',
			'Android-uni-app-x-vapor-SDK@101542-5.38/SDK/libs/app-runtime-release.aar'
		]
	]
	async function digest(path) {
		const hash = createHash('sha256')
		for await (const chunk of createReadStream(path)) hash.update(chunk)
		return hash.digest('hex').toUpperCase()
	}
	mkdirSync(join(local, 'downloads'), { recursive: true })
	for (const [name, url, expected, folder, entry, strip = 0] of packages) {
		const zip = join(local, 'downloads', name)
		const dest = join(local, folder)
		const options = { stdio: 'inherit', windowsHide: true }
		console.log('检查', name)
		if (!existsSync(zip) || (await digest(zip)) !== expected) {
			console.log('下载', name)
			execFileSync(
				'curl' + exe,
				[
					'-fsSL',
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
				options
			)
			if ((await digest(zip)) !== expected)
				throw new Error(name + ' 校验不符，已停止解压。请核对官方版本和 SHA-256。')
		}
		if (![entry].flat().every((path) => existsSync(join(dest, path)))) {
			console.log('解压', name)
			mkdirSync(dest, { recursive: true })
			execFileSync(
				'tar' + exe,
				['-xf', zip, '-C', dest, '--strip-components', String(strip)],
				options
			)
		}
	}
	if (!toolchain(local).ready) throw new Error('Android 工具链安装不完整')
	console.log('Android 工具链已就绪。首次打包请允许 Gradle 联网下载依赖。')
}
