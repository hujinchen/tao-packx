import { existsSync, readFileSync } from 'node:fs'
import { join, delimiter } from 'node:path'
import { spawnSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { readExport, readUniAppExport, projectInfo, projectManifest } from './project.mjs'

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

export function builderPath(projectType) {
	const configured = process.env.HBUILDER_PATH || process.env.HBUILDERV_PATH
	if (configured) return configured
	const { mac, ide } = host()
	const names =
		projectType === 'uni-app'
			? ['HBuilderX', 'HBuilderX-Alpha']
			: ['HBuilderV-Alpha', 'HBuilderV', 'HBuilderX', 'HBuilderX-Alpha']
	const roots = mac
		? ['/Applications', join(process.env.HOME || '', 'Applications')]
		: [
				'D:/',
				'C:/',
				process.env.ProgramFiles,
				process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs')
			]
	const dirs = roots
		.filter(Boolean)
		.flatMap((root) => names.map((name) => join(root, name + (mac ? '.app' : ''))))
	if (!mac) dirs.push(...(process.env.PATH || '').split(delimiter).filter(Boolean))
	return (
		dirs.find((dir) => {
			const hv = join(
				dir,
				mac ? 'Contents/Resources/app/product.json' : 'resources/app/product.json'
			)
			if (projectType !== 'uni-app' && /HBuilderV/i.test(dir) && existsSync(hv)) return true
			return (
				existsSync(join(dir, mac ? 'Contents/MacOS/cli' : 'cli.exe')) &&
				(mac || existsSync(join(dir, 'plugins/about/package.json')))
			)
		}) || (projectType === 'uni-app' ? dirs[0] : ide)
	)
}

export async function exportApp(project, target, source = projectManifest(project), tool) {
	const { projectType } = projectInfo(project, source)
	tool ??= builder(builderPath(projectType), host(), projectType)
	const env = { ...process.env, VSCODE_DEV: '' }
	delete env.ELECTRON_RUN_AS_NODE
	for (const key of Object.keys(env)) if (key.startsWith('TAO_PACKX_')) delete env[key]
	if (tool.kind === 'HBuilder V' && !host().mac) env.ELECTRON_RUN_AS_NODE = '1'
	process.send?.({ step: 1 })
	console.log('[1/3]', tool.kind, tool.version, '本地导出', project)
	if (tool.kind === 'HBuilderX') run(tool.program, ['open'], { env })
	run(tool.program, [...tool.args, 'project', 'open', '--path', project], { env })
	const command = projectType === 'uni-app-x' ? 'app-' + target : 'app'
	if (tool.kind === 'HBuilderX') {
		// 冷启动时 project open 可先于发布插件就绪。
		const listed = new RegExp('^publish ' + command + '\\s*$', 'm')
		const deadline = Date.now() + 15000
		while (!listed.test(run(tool.program, ['help'], { env, stdio: 'pipe' }))) {
			if (Date.now() >= deadline)
				throw new Error(
					'HBuilderX ' +
						tool.version +
						' 未加载 publish ' +
						command +
						'，请检查发行插件及版本兼容性'
				)
			await wait(500)
		}
	}
	const start = Date.now()
	run(
		tool.program,
		[...tool.args, 'publish', command, '--type', 'appResource', '--project', project],
		{ env }
	)
	return projectType === 'uni-app-x'
		? readExport(project, start, target, source, tool.version)
		: readUniAppExport(project, start, source, tool.version)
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

export function builder(ide, { mac } = host(), projectType) {
	const app = join(ide, mac ? 'Contents/Resources/app' : 'resources/app')
	const product = join(app, 'product.json')
	if (existsSync(product)) {
		if (projectType === 'uni-app')
			throw new Error('普通 uni-app 请使用 HBuilderX，当前选择的是 HBuilder V')
		const { hbuilderxVersion, nameShort } = JSON.parse(readFileSync(product, 'utf8'))
		if (!nameShort || !hbuilderxVersion)
			throw new Error('需要 HBuilder V 有效的产品信息和版本号')
		return checkedBuilder({
			kind: 'HBuilder V',
			version: hbuilderxVersion,
			program: mac ? join(app, 'bin/cli') : join(ide, nameShort + '.exe'),
			args: mac ? [] : [join(app, 'out/cli.js'), 'cli']
		})
	}
	const about = [
		join(ide, 'plugins/about/package.json'),
		join(ide, 'Contents/HBuilderX/plugins/about/package.json'),
		join(ide, 'Contents/MacOS/plugins/about/package.json'),
		join(ide, 'Contents/Resources/plugins/about/package.json')
	].find(existsSync)
	if (!about) {
		const name = projectType === 'uni-app' ? 'HBuilderX' : 'HBuilder V 或 HBuilderX'
		throw new Error('请选择 ' + name + (mac ? ' 的 .app 应用' : ' 安装目录'))
	}
	const { version } = JSON.parse(readFileSync(about, 'utf8'))
	const program = mac ? join(ide, 'Contents/MacOS/cli') : join(ide, 'cli.exe')
	return checkedBuilder({ kind: 'HBuilderX', version, program, args: [] })
}

function checkedBuilder(tool) {
	if (!/^\d+\.\d+\.\d{10}(?:-alpha)?$/.test(tool.version))
		throw new Error('无法识别 ' + tool.kind + ' 完整版本号：' + tool.version)
	if (!existsSync(tool.program))
		throw new Error('未找到 ' + tool.kind + ' CLI 启动程序 ' + tool.program)
	return tool
}

export function toolchain(local, { mac, exe, jdk } = host(), projectType = 'uni-app-x') {
	const classic = projectType === 'uni-app'
	const gradleVersion = classic ? '8.14.3' : '9.2.1'
	const javaHome = join(local, jdk)
	const gradle = join(local, 'gradle-' + gradleVersion + '/lib')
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
		join(gradle, 'gradle-gradle-cli-main-' + gradleVersion + '.jar'),
		join(gradle, 'gradle-gradle-cli-' + gradleVersion + '.jar'),
		join(gradle, 'agents/gradle-instrumentation-agent-' + gradleVersion + '.jar')
	]
	const required = [
		...jdkFiles,
		...gradleFiles,
		aapt,
		aapt2,
		zipalign,
		join(tools, 'lib/apksigner.jar'),
		join(local, 'android-sdk/platforms/android-36/android.jar'),
		join(local, 'android-sdk/platform-tools/adb' + exe)
	]
	return {
		gradleVersion,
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
