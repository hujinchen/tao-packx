import { ensureVaporSdk, digest, download } from './vapor-sdk.mjs'
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { builder, builderPath, host, toolchain, extractArchive } from './platform.mjs'
import { uniAppSdk, sdkDirectory } from './project.mjs'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
	options: {
		'platform': { type: 'string', default: 'android' },
		'sdk': { type: 'string' },
		'help': { type: 'boolean', short: 'h' },
		'project-type': { type: 'string' }
	}
})
if (values.help) {
	console.log(
		'node setup.mjs [--platform android|ios] [--project-type uni-app|uni-app-x] [--sdk 普通离线SDK解压目录]'
	)
	process.exit(0)
}
const projectType = values['project-type'] || (values.sdk ? 'uni-app' : 'uni-app-x')
if (!['uni-app', 'uni-app-x'].includes(projectType))
	throw new Error('--project-type 只支持 uni-app 和 uni-app-x')
const classic = projectType === 'uni-app'
if (!['android', 'ios'].includes(values.platform))
	throw new Error('--platform 只支持 android 或 ios')
const workspace = resolve(process.env.TAO_PACKX_HOME || import.meta.dirname)
const local = join(workspace, '.local')
const { version } = builder(builderPath(projectType), host(), projectType)
if (classic && (values.sdk || values.platform === 'ios'))
	uniAppSdk(
		values.sdk || sdkDirectory(workspace, values.platform, version),
		values.platform,
		version
	)
if (values.platform === 'ios') {
	const { checkXcode } = await import('./ios.mjs')
	console.log(await checkXcode(classic))
	if (!classic) await ensureVaporSdk(local, 'ios', version)
	console.log('iOS 环境已就绪')
} else {
	const { mac } = host()
	const { packages: targets, gradleVersion } = toolchain(local, host(), projectType)
	const cpu = process.arch === 'arm64' ? 'aarch64' : 'x64'
	const archive = 'microsoft-jdk-21.0.13.1-1-macos-' + cpu + '.tar.gz'
	const buildTools = mac ? 'build-tools_r36_macosx.zip' : 'build-tools_r36_windows.zip'
	const platformTools = 'platform-tools_r37.0.3-' + (mac ? 'darwin' : 'win') + '.zip'
	const gradle = 'gradle-' + gradleVersion + '-bin.zip'
	const google = 'https://dl.google.com/android/repository/'
	const packages = [
		mac
			? [
					archive,
					'https://aka.ms/download-jdk/' + archive,
					cpu === 'x64'
						? 'C7294AFBF4747CAA23845CF375A1D86A83A586F751C801C362CFFF3780D755A6'
						: 'DFDDE2116C13F8F6674D595753E70095F42085BF243195923E2E09D4C6CB06B8',
					targets.jdk,
					0
				]
			: [
					'jdk21.zip',
					'https://aka.ms/download-jdk/microsoft-jdk-21.0.13.1-1-windows-x64.zip',
					'206E1FFF36E6651CF3317901F185B66E755B4A4CBAC916260B3595444DEB5452',
					targets.jdk
				],
		[
			gradle,
			[
				'https://repo.huaweicloud.com/gradle/' + gradle,
				'https://mirrors.cloud.tencent.com/gradle/' + gradle,
				'https://services.gradle.org/distributions/' + gradle
			],
			classic
				? 'BD71102213493060956EC229D946BEEE57158DBD89D0E62B91BCA0FA2C5F3531'
				: '72F44C9F8EBCB1AF43838F45EE5C4AA9C5444898B3468AB3F4AF7B6076C5BC3F',
			targets.gradle
		],
		[
			'platform-36_r02.zip',
			google + 'platform-36_r02.zip',
			'37607369A28C5B640B3A7998868D45898EBCB777565A0E85F9ACF36F29631D2E',
			targets.platform
		],
		[
			buildTools,
			google + buildTools,
			mac
				? '04E7F3A72044DE4926FA038FA0E251A37BBA1E1C3FB8BEAB6F8401BFD9EB4BF3'
				: 'AA1095CB14D83E483818A748A2C06FAAEB8E601561B06A356A119A1B2CA280D3',
			targets.buildTools
		],
		[
			mac ? platformTools : 'platform-tools-windows.zip',
			google + platformTools,
			mac
				? 'DF21339B9371FEF9B19264404338DC686F59A88A1DCE634B963DA344909001D6'
				: '89D108360A3BF2924D3BEA837239EDACCC22FD6FF5BEFD3787C4348A9FE4F09D',
			targets.platformTools
		]
	]
	mkdirSync(join(local, 'downloads'), { recursive: true })
	for (const [name, sources, expected, target, strip = 1] of packages) {
		const zip = join(local, 'downloads', name)
		const sha256 = expected.toLowerCase()
		console.log('检查', name)
		if (!existsSync(zip) || (await digest(zip)) !== sha256) await download(sources, zip, sha256)
		if (!target.ready) {
			console.log('解压', name)
			extractArchive(zip, target.dir, strip)
		}
	}
	if (!toolchain(local, host(), projectType).ready) throw new Error('Android 工具链安装不完整')
	if (!classic) await ensureVaporSdk(local, 'android', version)
	console.log('Android 工具链已就绪。首次打包请允许 Gradle 联网下载依赖。')
}
