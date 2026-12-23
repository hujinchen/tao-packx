import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { sdkVersion, readExport } from './project.mjs'
export { sdkVersion }

export function run(program, args, options = {}) {
	const result = spawnSync(program, args, {
		windowsHide: true,
		encoding: 'utf8',
		stdio: 'inherit',
		maxBuffer: 32 * 1024 * 1024,
		...options
	})
	if (result.error) throw result.error
	if (result.status !== 0) {
		if (result.stderr) console.error(result.stderr)
		if (result.stdout) console.error(result.stdout.slice(-1800))
		throw new Error(program + ' 执行失败，退出码 ' + result.status)
	}
	return result.stdout
}

export function exportApp(project, target) {
	const { program, args } = builder(process.env.HBUILDERV_PATH || host().ide)
	const env = { ...process.env, VSCODE_DEV: '' }
	delete env.ELECTRON_RUN_AS_NODE
	for (const key of Object.keys(env)) if (key.startsWith('TAO_PACKX_')) delete env[key]
	if (!host().mac) env.ELECTRON_RUN_AS_NODE = '1'
	process.send?.({ step: 1 })
	console.log('[1/3] HBuilder V 本地导出', project)
	run(program, [...args, 'project', 'open', '--path', project], { env })
	const start = Date.now()
	run(
		program,
		[...args, 'publish', 'app-' + target, '--type', 'appResource', '--project', project],
		{ env }
	)
	return readExport(project, start, target)
}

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

export function toolchain(local, { mac, exe, jdk } = host()) {
	const javaHome = join(local, jdk)
	const gradle = join(local, 'gradle-9.2.1/lib')
	const tools = join(local, 'android-sdk/build-tools/36.0.0')
	const java = join(javaHome, 'bin/java' + exe)
	const aapt = join(tools, 'aapt' + exe)
	const aapt2 = join(tools, 'aapt2' + exe)
	const zipalign = join(tools, 'zipalign' + exe)
	const jdkFiles = [
		java,
		join(javaHome, 'bin/javac' + exe),
		join(javaHome, 'lib/jvm.cfg'),
		join(javaHome, 'lib/modules'),
		join(javaHome, mac ? 'lib/server/libjvm.dylib' : 'bin/server/jvm.dll')
	]
	const gradleFiles = [
		join(gradle, 'gradle-gradle-cli-main-9.2.1.jar'),
		join(gradle, 'gradle-gradle-cli-9.2.1.jar'),
		join(gradle, 'agents/gradle-instrumentation-agent-9.2.1.jar')
	]
	const required = [
		...jdkFiles,
		...gradleFiles,
		aapt,
		aapt2,
		zipalign,
		join(tools, 'lib/apksigner.jar'),
		join(local, 'android-sdk/platforms/android-36/android.jar'),
		join(local, 'android-sdk/platform-tools/adb' + exe),
		join(local, 'Android-uni-app-x-vapor-SDK@101542-5.38/SDK/libs/app-runtime-release.aar')
	]
	return {
		jdkFiles,
		gradleFiles,
		javaHome,
		java,
		gradle,
		tools,
		aapt,
		aapt2,
		zipalign,
		ready: required.every(existsSync)
	}
}
