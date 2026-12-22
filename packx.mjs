import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, copyFileSync, writeFileSync, cpSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { parseArgs } from 'node:util'
import { validatePackage, readExport, verifyApk, projectInfo } from './project.mjs'
import { builder, host, toolchain } from './platform.mjs'
import { prepareNative, verifyRegistration } from './native.mjs'

const root = import.meta.dirname
const workspace = process.env.TAO_PACKX_HOME || root
const local = join(workspace, '.local')

function run(program, args, options = {}) {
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

function main() {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			package: { type: 'string' },
			icon: { type: 'string' },
			online: { type: 'boolean' },
			sign: { type: 'boolean' },
			help: { type: 'boolean', short: 'h' }
		}
	})
	if (values.help || positionals.length !== 1) {
		console.log(
			'node packx.mjs <项目目录> [--package dev.taopackx.demo] [--icon 项目内.png] [--online] [--sign]'
		)
		if (!values.help) process.exitCode = 1
		return
	}
	const begin = Date.now()
	const project = resolve(positionals[0])
	if (!existsSync(join(project, 'manifest.json'))) throw new Error('项目目录缺少 manifest.json')
	const packageName = values.package ?? projectInfo(project).packageName
	validatePackage(packageName)
	const icon = values.icon && resolve(project, values.icon)
	if (icon && (!existsSync(icon) || !/[.](png|jpe?g)$/i.test(icon)))
		throw new Error('请指定存在的 PNG 或 JPEG 图标')
	if (values.sign) {
		for (const key of [
			'TAO_PACKX_STORE',
			'TAO_PACKX_ALIAS',
			'TAO_PACKX_STORE_PASSWORD',
			'TAO_PACKX_KEY_PASSWORD'
		]) {
			if (!process.env[key]) throw new Error('自有签名缺少环境变量 ' + key)
		}
		process.env.TAO_PACKX_STORE = resolve(process.env.TAO_PACKX_STORE)
		if (!existsSync(process.env.TAO_PACKX_STORE)) throw new Error('签名文件不存在')
	}
	const { javaHome, java, tools, gradle, aapt, aapt2, zipalign, ready } = toolchain(local)
	if (!ready) throw new Error('请先在环境设置中安装工具链，命令行可执行 node setup.mjs')
	const { program, args: prefix } = builder(process.env.HBUILDERV_PATH || host().ide)
	const env = { ...process.env }
	delete env.ELECTRON_RUN_AS_NODE
	const cliEnv = { ...env, VSCODE_DEV: '' }
	for (const key of Object.keys(cliEnv)) if (key.startsWith('TAO_PACKX_')) delete cliEnv[key]
	if (!host().mac) cliEnv.ELECTRON_RUN_AS_NODE = '1'
	const cli = (...args) => run(program, [...prefix, ...args], { env: cliEnv })
	process.send?.({ step: 1 })
	console.log('[1/3] HBuilder V 本地导出', project)
	cli('project', 'open', '--path', project)
	const start = Date.now()
	cli('publish', 'app-android', '--type', 'appResource', '--project', project)
	const { resources, manifest } = readExport(project, start)
	const signing = values.sign ? 'signed' : 'test'
	const nativeDir = join(local, 'build', packageName, signing, 'native')
	const native = prepareNative(project, resources, manifest, nativeDir)
	console.log('Android minSdk', native.minSdk, 'ABI', native.abis.join(', '))
	console.log(
		'UTS 插件',
		native.plugins.map((p) => p.id).join(', ') || '无',
		'本地 AAR/JAR',
		native.libraries.length,
		'SO',
		native.soFiles.length
	)
	process.send?.({ step: 2 })
	console.log(
		'[2/3]',
		manifest.name,
		manifest.version.name,
		packageName,
		values.sign ? '自有签名' : '测试签名',
		values.online ? '允许下载依赖' : 'Gradle 离线'
	)
	// 安装目录只读，Gradle 在用户工作目录中运行，沿用相邻的 .local 缓存与签名。
	const android = join(workspace, process.env.TAO_PACKX_HOME ? '.tao-packx-android' : 'android')
	if (process.env.TAO_PACKX_HOME)
		cpSync(join(root, 'android'), android, {
			recursive: true,
			filter: (path) => !/[\\/](build|\.gradle|\.kotlin)$/.test(path)
		})
	run(
		java,
		[
			'-javaagent:' + join(gradle, 'agents/gradle-instrumentation-agent-9.2.1.jar'),
			'-jar',
			join(gradle, 'gradle-gradle-cli-main-9.2.1.jar'),
			':app:assembleRelease',
			'--console=plain',
			'-PresourcesDir=' + resources,
			'-PnativeDir=' + nativeDir,
			'-PpackageName=' + packageName,
			...(values.online ? [] : ['--offline']),
			...(values.sign ? ['-PownSigning=true'] : []),
			...(icon ? ['-PappIcon=' + icon] : [])
		],
		{
			cwd: android,
			env: {
				...env,
				JAVA_HOME: javaHome,
				ANDROID_HOME: join(local, 'android-sdk'),
				ANDROID_SDK_ROOT: join(local, 'android-sdk'),
				ANDROID_USER_HOME: join(local, 'android-user'),
				GRADLE_USER_HOME: join(local, 'gradle-home')
			}
		}
	)
	const apk = join(local, 'build', packageName, signing, 'outputs/apk/release/app-release.apk')
	process.send?.({ step: 3 })
	console.log('[3/3] 校验签名、对齐、启动入口、插件注册和资源')
	verifyRegistration(nativeDir, native.plugins)
	const report = run(java, ['-jar', join(tools, 'lib/apksigner.jar'), 'verify', '--verbose', apk], {
		stdio: ['ignore', 'pipe', 'inherit']
	})
	const log = join(local, 'build', packageName, signing, 'signature.log')
	writeFileSync(log, report)
	const warnings = report.match(/^WARNING: META-INF\/.*not protected by signature.*$/gm) ?? []
	console.log(report.replace(/^WARNING: META-INF\/.*not protected by signature.*$/gm, '').trim())
	if (warnings.length)
		console.warn('v1 签名未覆盖 ' + warnings.length + ' 个 META-INF 元数据条目，详见 ' + log)
	run(zipalign, ['-c', '-P', '16', '4', apk])
	verifyApk(
		run(aapt2, ['dump', 'badging', apk], { stdio: 'pipe' }),
		run(aapt, ['list', apk], { stdio: 'pipe' }),
		manifest,
		packageName,
		native
	)
	const output = process.env.TAO_PACKX_OUTPUT || join(workspace, 'output')
	mkdirSync(output, { recursive: true })
	const file = join(output, [packageName, manifest.version.code, signing].join('-') + '.apk')
	copyFileSync(apk, file)
	process.send?.({ file })
	console.log('打包完成，用时 ' + ((Date.now() - begin) / 1000).toFixed(1) + ' 秒', file)
}

try {
	main()
} catch (error) {
	console.error('打包失败', error.message)
	process.exitCode = 1
}
