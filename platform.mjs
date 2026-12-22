import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sdkVersion } from './project.mjs'
export { sdkVersion }

export function host(platform = process.platform, arch = process.arch) {
	const mac = platform === 'darwin'
	if (!(mac && ['x64', 'arm64'].includes(arch)) && !(platform === 'win32' && arch === 'x64'))
		throw new Error('需要 Windows x64 或 macOS Intel / Apple 芯片')
	return {
		mac,
		exe: mac ? '' : '.exe',
		jdk: mac ? 'jdk21-' + arch + '/jdk-21.0.13.1+2/Contents/Home' : 'jdk21',
		ide: mac ? '/Applications/HBuilderV-Alpha.app' : 'D:/HBuilderV-Alpha'
	}
}

export function builder(ide, { mac } = host()) {
	const app = join(ide, mac ? 'Contents/Resources/app' : 'resources/app')
	const product = join(app, 'product.json')
	if (!existsSync(product)) throw new Error('请选择 HBuilder V 安装目录或 .app 应用')
	const { hbuilderxVersion, nameShort } = JSON.parse(readFileSync(product, 'utf8'))
	if (hbuilderxVersion !== sdkVersion)
		throw new Error('需要 HBuilder V ' + sdkVersion + '，当前版本为 ' + hbuilderxVersion)
	const program = mac ? join(app, 'bin/cli') : join(ide, nameShort + '.exe')
	if (!existsSync(program)) throw new Error('未找到 HBuilder V 启动程序 ' + program)
	return { program, args: mac ? [] : [join(app, 'out/cli.js'), 'cli'] }
}

export function toolchain(local, { exe, jdk } = host()) {
	const javaHome = join(local, jdk)
	const gradle = join(local, 'gradle-9.2.1/lib')
	const tools = join(local, 'android-sdk/build-tools/36.0.0')
	const java = join(javaHome, 'bin/java' + exe)
	const aapt = join(tools, 'aapt' + exe)
	const aapt2 = join(tools, 'aapt2' + exe)
	const zipalign = join(tools, 'zipalign' + exe)
	const required = [
		java,
		aapt,
		aapt2,
		zipalign,
		join(tools, 'lib/apksigner.jar'),
		join(gradle, 'gradle-gradle-cli-main-9.2.1.jar'),
		join(local, 'android-sdk/platforms/android-36/android.jar'),
		join(local, 'android-sdk/platform-tools/adb' + exe),
		join(local, 'Android-uni-app-x-vapor-SDK@101542-5.38/SDK/libs/app-runtime-release.aar')
	]
	return { javaHome, java, gradle, tools, aapt, aapt2, zipalign, ready: required.every(existsSync) }
}
