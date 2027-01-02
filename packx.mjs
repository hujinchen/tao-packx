import { ensureVaporSdk, vaporSdk } from './vapor-sdk.mjs'
import { randomUUID } from 'node:crypto'
import { existsSync, copyFileSync, writeFileSync, cpSync, renameSync, rmSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { once } from 'node:events'
import {
	validateAndroidVersion,
	validatePackage,
	verifyAndroidSettings,
	verifyDebugBase,
	debugBasePath,
	verifyApk,
	projectInfo,
	projectManifest,
	sdkDirectory,
	uniAppSdk
} from './project.mjs'
import {
	run,
	exportApp,
	toolchain,
	builder,
	builderPath,
	host,
	probeDirectory,
	androidCertificate
} from './platform.mjs'
import { prepareNative, verifyRegistration, vaporAndroidPlan } from './native.mjs'
import { comparePackages, inspectPackage, releaseCheck } from './report.mjs'

const root = import.meta.dirname
const workspace = resolve(process.env.TAO_PACKX_HOME || root)
const local = join(workspace, '.local')

function printCertificate(cert) {
	console.log('证书 SHA1', cert.sha1, '\n证书 SHA256', cert.sha256, '\n有效期至', cert.validTo)
}

async function main() {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			'platform': { type: 'string', default: 'android' },
			'check-plugins': { type: 'boolean' },
			'check': { type: 'boolean' },
			'compare': { type: 'string' },
			'alipay-from-ipa': { type: 'string' },
			'release': { type: 'boolean' },
			'previous-code': { type: 'string' },
			'test-certificate': { type: 'boolean' },
			'allow-missing-plugins': { type: 'boolean' },
			'sdk': { type: 'string' },
			'appkey': { type: 'string' },
			'bundle': { type: 'string' },
			'profile': { type: 'string' },
			'package': { type: 'string' },
			'icon': { type: 'string' },
			'online': { type: 'boolean' },
			'debug-base': { type: 'boolean' },
			'sign': { type: 'boolean' },
			'help': { type: 'boolean', short: 'h' }
		}
	})
	if (values.help || positionals.length !== 1) {
		console.log(
			'Android: node packx.mjs <项目目录> [--package dev.taopackx.demo] [--icon 项目内.png] [--online] [--sign]\niOS (Mac): node packx.mjs <项目目录> --platform ios --profile app.mobileprovision [--bundle com.example.demo] [--icon 项目内.png]'
		)
		console.log(
			'普通 uni-app 另需 HBuilderX、--sdk <离线 SDK 解压目录>、--appkey <AppKey>（或使用 TAO_PACKX_APPKEY）'
		)
		console.log(
			'只预检普通 uni-app 插件：node packx.mjs <项目目录> --check-plugins [--platform android|ios]'
		)
		console.log('--test-certificate 生成或读取 Android 测试签名并显示证书指纹，无需 AppKey')
		console.log('--check 只检查本地打包配置、输出目录和签名信息，不下载、不导出、不构建')
		console.log(
			'打包后自动生成同目录的 .report.json。--release 有发布阻断项时停止交付，--previous-code <上次版本码> 检查升级版本'
		)
		console.log('离线比较同版本安装包：node packx.mjs <本地包> --compare <云包>')
		console.log(
			'普通 iOS 项目可加 --alipay-from-ipa <同应用已签名 IPA> --bundle <Bundle ID> 复用支付宝回调'
		)
		console.log('允许缺失第三方原生插件继续构建：--allow-missing-plugins（风险包）')
		console.log(
			'--debug-base 生成自定义调试基座，覆盖项目 unpackage/debug 下的同名基座，仅供真机调试'
		)
		if (!values.help) process.exitCode = 1
		return
	}
	const begin = Date.now()
	const project = resolve(positionals[0])
	if (values.compare !== undefined) {
		const local = await inspectPackage(project)
		const cloud = await inspectPackage(resolve(values.compare))
		const differences = comparePackages(local, cloud)
		console.log(
			JSON.stringify(
				{ identity: local.identity, local: local.sha256, cloud: cloud.sha256, differences },
				null,
				2
			)
		)
		return
	}
	const previousCode = values['previous-code']
	if (previousCode !== undefined && !/^\d+$/.test(previousCode))
		throw new Error('--previous-code 请填写上次发布的整数版本码')
	if (!existsSync(join(project, 'manifest.json'))) throw new Error('项目目录缺少 manifest.json')
	if (!['android', 'ios'].includes(values.platform))
		throw new Error('--platform 只支持 android 或 ios')
	const debugBase = values['debug-base'] ?? false
	if (
		values.release &&
		(debugBase ||
			values['allow-missing-plugins'] ||
			(values.platform === 'android' && !values.sign))
	)
		throw new Error('--release 请使用自有签名或 App Store 描述文件，关闭调试基座和风险打包')
	if (debugBase) console.log('生成自定义调试基座，仅供 HBuilderX 真机运行，请勿发布')
	const source = projectManifest(project)
	const info = projectInfo(project, source)
	const classic = info.projectType === 'uni-app'
	if (!values['check-plugins'] && !source.appid)
		throw new Error('请在 manifest.json 中填写 AppID')
	if (values['test-certificate']) {
		if (values.platform !== 'android' || values.sign || values.check || values['check-plugins'])
			throw new Error('--test-certificate 仅用于 Android 测试签名，请单独使用')
		const packageName = values.package ?? info.packageName
		validatePackage(packageName)
		console.log('AppID', source.appid, 'Android 包名', packageName)
		printCertificate(await androidCertificate(local, null, true))
		return
	}
	if (info.vaporIssue) throw new Error(info.vaporIssue)
	if (!classic && !info.vapor)
		console.warn('未确认 uni-app x 的编译模式，仅支持 Vapor 字节码，导出后将再次检查。')
	if (
		values.platform === 'android' &&
		!values['check-plugins'] &&
		source.versionCode !== undefined
	)
		validateAndroidVersion(source.versionCode)
	if (values['allow-missing-plugins'] && !classic)
		throw new Error('--allow-missing-plugins 仅用于普通 uni-app 项目')
	if (values['check-plugins'] && !classic) throw new Error('插件预检仅适用于普通 uni-app')
	if (values.check && values['check-plugins'])
		throw new Error('--check 已包含插件预检，请单独使用其中一个选项')
	if (values['alipay-from-ipa']) {
		const plus = source['app-plus']
		const alipay = plus?.distribute?.sdkConfigs?.payment?.alipay
		if (
			!classic ||
			values.platform !== 'ios' ||
			!plus?.modules?.Payment ||
			!alipay ||
			(alipay.__platform__ && !alipay.__platform__.includes('ios'))
		)
			throw new Error('--alipay-from-ipa 仅用于已启用支付宝支付的普通 iOS 项目')
		if (alipay.scheme || alipay.appid)
			throw new Error('项目已有支付宝配置，请移除 --alipay-from-ipa')
		const { alipayFromIpa } = await import('./ios/uniapp.mjs')
		alipay.scheme = alipayFromIpa(
			values['alipay-from-ipa'],
			source.appid,
			values.bundle ?? info.bundle
		)
		console.log('已从同应用 IPA 读取支付宝回调，仅本次生效')
	}
	let vaporIos
	let associatedDomains
	if (classic) {
		const { previewUniAppPlugins } = await import('./uniapp-plugins.mjs')
		const report = previewUniAppPlugins(project, {
			platform: values.platform,
			packageName: values.package ?? info.packageName,
			workspace,
			source
		})
		associatedDomains = report.associatedDomains
		console.log('已声明的官方模块', report.modules.join('、') || '无')
		for (const issue of report.moduleIssues) console.error('模块兼容性', issue)
		for (const plugin of report.plugins)
			console.log(plugin.id, plugin.issue || (plugin.imported ? '已导入' : '项目内已配置'))
		for (const item of report.uts)
			console.log(
				item.id,
				item.encrypted
					? '加密 UTS，若参与打包请准备授权源码或使用 HBuilderX 云打包'
					: 'UTS，待导出验证'
			)
		console.log(
			'插件预检完成，阻断',
			report.blocked,
			'项，提醒',
			report.warnings,
			'项。实际以本次导出为准。'
		)
		if (values['check-plugins']) {
			if (report.blocked || report.warnings) process.exitCode = 1
			return
		}
		if (
			report.moduleIssues.length ||
			report.plugins.some(
				(p) => p.issue && (!p.skippable || !values['allow-missing-plugins'])
			)
		)
			throw new Error('插件或官方模块预检未通过，请处理上方问题。')
	} else if (values.platform === 'android') {
		const plan = vaporAndroidPlan(
			project,
			source,
			undefined,
			undefined,
			values.package ?? info.packageName
		)
		console.log('Vapor Android minSdk', plan.minSdk, 'targetSdk', plan.targetSdk)
	} else {
		const { vaporIosPlan } = await import('./ios.mjs')
		vaporIos = vaporIosPlan(project, source)
	}
	const appkey = (values.appkey ?? process.env.TAO_PACKX_APPKEY)?.trim()
	const icon = values.icon && resolve(project, values.icon)
	if (icon && (!existsSync(icon) || !/\.(png|jpe?g)$/i.test(icon)))
		throw new Error('请指定存在的 PNG 或 JPEG 图标')
	const icons = icon ? { preview: icon, files: {} } : info.icons[values.platform]
	if (icons.missing?.length)
		console.warn(
			'项目图标缺失或格式不支持：' +
				icons.missing.join('、') +
				(icons.preview ? '。使用可用图标补齐所需尺寸。' : '。将使用默认图标。')
		)
	let sdk
	const tool = builder(builderPath(info.projectType), host(), info.projectType)
	if (classic) {
		sdk = uniAppSdk(
			values.sdk || sdkDirectory(workspace, values.platform, tool.version),
			values.platform,
			tool.version
		)
	} else if (values.sdk || values.appkey) throw new Error('--sdk 和 --appkey 仅用于普通 uni-app')
	const baseFile = debugBase && debugBasePath(project, values.platform, info.projectType)
	const output = baseFile
		? dirname(baseFile)
		: resolve(process.env.TAO_PACKX_OUTPUT || join(workspace, 'output'))
	try {
		probeDirectory(output)
	} catch (error) {
		throw new Error(
			(debugBase ? '调试基座目录' : '输出目录') +
				'不可写，请检查目录和权限：' +
				output +
				'（' +
				error.code +
				'）'
		)
	}
	console.log('开发工具', tool.kind, tool.version, 'AppID', source.appid)
	console.log('输出目录可写', output)
	function checkOnly() {
		if (classic && !appkey)
			throw new Error('普通 uni-app 需要 DCloud AppKey，请设置 TAO_PACKX_APPKEY 或 --appkey')
		if (!values.check) return false
		if (!classic && !vaporSdk(local, values.platform, tool.version).ready)
			console.log('打包时需联网下载匹配的 Vapor SDK')
		console.log('本地配置检查通过，实际资源和依赖将在构建时验证。')
		return true
	}
	let skippedIds = []
	async function deliver(artifact, signing, evidence, skipped = []) {
		const report = await inspectPackage(artifact, evidence)
		const { identifier, code, version, appid, type } = report.identity
		if (
			appid !== source.appid ||
			type !== (classic ? 'uni-app' : 'Vapor') ||
			(evidence.cert &&
				evidence.cert.sha256.replaceAll(':', '').toLowerCase() !== report.facts.certificate)
		)
			throw new Error('安装包的 AppID、项目类型或签名证书与构建配置不一致')
		Object.assign(report, {
			tool: tool.kind,
			toolVersion: tool.version,
			signing,
			skipped: skippedIds,
			defaultIcon: !icons.preview,
			previousCode,
			plugins: evidence.plugins ?? evidence.native.plugins.map((p) => p.id),
			modules: evidence.modules ?? report.facts.modules
		})
		report.release = releaseCheck(report, previousCode)
		const { status, blocks, warnings } = report.release
		console.log('发布前检查', status)
		for (const message of blocks) console.warn('阻断', message)
		for (const message of warnings) console.warn('提醒', message)
		const json = JSON.stringify(report, null, 2) + '\n'
		if (values.release && blocks.length) {
			writeFileSync(artifact + '.report.json', json, { mode: 0o600 })
			throw new Error('发布前检查未通过，未交付安装包。报告见 ' + artifact + '.report.json')
		}
		const name = [identifier, code, signing].join('-')
		const file =
			baseFile ||
			join(
				output,
				name +
					(skipped.length ? '-risk' : '') +
					(values.platform === 'ios' ? '.ipa' : '.apk')
			)
		// 同目录写完再替换，取消或复制失败时保留上一次成功的包。
		const temp = join(output, '.tao-packx-' + randomUUID() + '.tmp')
		try {
			copyFileSync(artifact, temp)
			writeFileSync(temp + '.json', json, { mode: 0o600 })
			renameSync(temp, file)
			renameSync(temp + '.json', file + '.report.json')
		} finally {
			rmSync(temp, { force: true })
			rmSync(temp + '.json', { force: true })
		}
		console.log('构建报告', file + '.report.json')
		if (skipped.length)
			console.warn(
				'风险包：已跳过缺少离线原生实现的插件\n' +
					skipped.join('\n') +
					'\n相关功能可能不可用或导致运行时错误'
			)
		process.send?.({
			file,
			skipped,
			details: {
				identifier,
				version,
				code,
				release: status,
				signing,
				debugBase,
				appid: source.appid,
				name: info.name,
				abis: report.facts.abis
			}
		})
		console.log('打包完成，用时 ' + ((Date.now() - begin) / 1000).toFixed(1) + ' 秒', file)
	}
	let allowMissingPlugins = values['allow-missing-plugins']
	async function checkExportedPlugins(resources) {
		const { inspectUniAppPlugins } = await import('./uniapp-plugins.mjs')
		const inspection = inspectUniAppPlugins(project, {
			platform: values.platform,
			packageName: values.package ?? info.packageName,
			resources,
			workspace,
			source
		})
		skippedIds = [
			...inspection.missing.map((p) => p.id),
			...inspection.nativeUniModules.filter((p) => p.issue).map((p) => p.name)
		]
		if (values.release && inspection.issues.length)
			throw new Error(inspection.issues.join('\n'))
		if (inspection.canSkip && !allowMissingPlugins && process.send) {
			// 源码更新后，仍在运行的旧桌面端只能接收进度，无法回复确认请求。
			if (process.env.TAO_PACKX_CONFIRM_RISK !== '1')
				throw new Error(
					inspection.issues.join('\n') +
						'\n当前窗口不支持风险打包确认。请重启 Tao PackX，或在「管理插件」中勾选「风险打包」后重试。'
				)
			console.log('项目资源已导出，等待在 Tao PackX 窗口确认是否风险打包…')
			process.send({ confirmRisk: inspection.issues })
			const [answer] = await once(process, 'message')
			if (!answer.allowMissingPlugins) {
				console.warn(inspection.issues.join('\n'))
				console.log('已取消打包。')
				return null
			}
			allowMissingPlugins = true
			console.log('已选择风险打包，使用本次导出的资源继续构建。')
		}
		return inspection
	}
	if (values.platform === 'ios') {
		if (values.package || values.sign || values.online)
			throw new Error(
				'iOS 请使用 --bundle 和 --profile；--package、--sign、--online 仅用于 Android'
			)
		const { buildIos, checkXcode, checkIosSigning } = await import('./ios.mjs')
		console.log(
			await checkXcode(
				classic ||
					['uni-map-tencent', 'uni-barcode-scanning', 'uni-push', 'uni-verify'].some(
						(name) => vaporIos.selected.has(name)
					)
			)
		)
		const { profile } = values
		const { bundle, ...sign } = await checkIosSigning({
			push: classic ? !!source['app-plus']?.modules?.Push : vaporIos.selected.has('uni-push'),
			associatedDomains: associatedDomains ?? vaporIos?.associatedDomains,
			profile,
			bundle: values.bundle ?? (info.bundle || undefined),
			debugBase
		})
		console.log('iOS 签名匹配', bundle, sign.method)
		if (values.release && sign.method !== 'app-store-connect')
			throw new Error('--release 需要 App Store 描述文件')
		if (checkOnly()) return
		const config = { project, bundle, profile, debugBase, icons, workspace }
		let result
		if (classic) {
			const { buildUniAppIos } = await import('./ios/uniapp.mjs')
			const { resources } = await exportApp(project, 'ios', source, tool)
			const inspection = await checkExportedPlugins(resources)
			if (!inspection) return
			result = buildUniAppIos({
				sign,
				...config,
				resources,
				manifest: source,
				sdkPath: sdk,
				appKey: appkey,
				inspection,
				allowMissingPlugins
			})
		} else result = await buildIos({ ...config, tool, sign, source })
		await deliver(result.ipa, sign.method, { ...result, sign }, result.skipped)
		return
	}
	if (values.bundle || values.profile)
		throw new Error('--bundle 和 --profile 需要同时指定 --platform ios')
	const packageName = values.package ?? info.packageName
	validatePackage(packageName)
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
	const { javaHome, java, tools, gradleFiles, aapt, aapt2, zipalign, ready } = toolchain(
		local,
		host(),
		info.projectType
	)
	if (!ready)
		throw new Error(
			'请先在环境设置中安装工具链，命令行可执行 node setup.mjs' +
				(classic ? ' --project-type uni-app' : '')
		)
	console.log('Android 包名', packageName, values.sign ? '自有签名' : '测试签名')
	const cert = await androidCertificate(
		local,
		values.sign && {
			store: process.env.TAO_PACKX_STORE,
			alias: process.env.TAO_PACKX_ALIAS,
			storePassword: process.env.TAO_PACKX_STORE_PASSWORD
		}
	)
	process.send?.({ certificate: cert })
	if (cert) printCertificate(cert)
	else console.log('首次构建时将创建测试签名，也可提前用 --test-certificate 生成并查看指纹。')
	if (classic) console.log('请自行核对 AppKey 与 AppID、包名和证书 SHA1 的绑定。')
	if (checkOnly()) return
	if (!classic) sdk = await ensureVaporSdk(local, 'android', tool.version)
	const env = { ...process.env }
	delete env.ELECTRON_RUN_AS_NODE
	if (classic) env.TAO_PACKX_APPKEY = appkey
	else delete env.TAO_PACKX_APPKEY
	const { resources, manifest } = await exportApp(project, 'android', source, tool)
	if (source.versionCode === undefined) validateAndroidVersion(manifest.version?.code)
	const inspection = classic ? await checkExportedPlugins(resources) : null
	if (classic && !inspection) return
	const signing = values.sign ? 'signed' : 'test'
	const build = join(
		local,
		'build',
		classic ? 'android-uniapp' : '',
		packageName,
		signing + (inspection?.issues.length ? '-risk' : '') + (debugBase ? '-base' : '')
	)
	const nativeDir = join(build, 'native')
	const uni = classic && (await import('./android-uniapp/native.mjs'))
	const native = classic
		? uni.prepareUniAndroid({
				source,
				debugBase,
				workspace,
				inspection,
				allowMissingPlugins,
				project,
				resources,
				manifest,
				sdk,
				dir: nativeDir,
				packageName
			})
		: prepareNative(project, resources, manifest, nativeDir, debugBase, source, sdk)
	writeFileSync(join(nativeDir, 'icons.json'), JSON.stringify(icons))
	console.log(
		'Android minSdk',
		native.minSdk,
		'targetSdk',
		native.targetSdk,
		'ABI',
		native.abis.join(', ')
	)
	console.log(
		'原生插件',
		native.plugins.map((p) => p.id).join(', ') || '无',
		'本地 AAR/JAR',
		native.libraries.length,
		'SO',
		native.soFiles.length
	)
	process.send?.({ step: 2, buildDir: build })
	console.log(
		'[2/3]',
		manifest.name,
		manifest.version.name,
		packageName,
		values.sign ? '自有签名' : '测试签名',
		values.online ? '允许下载依赖' : 'Gradle 离线'
	)
	// 安装目录只读，Gradle 在用户工作目录中运行，沿用相邻的 .local 缓存与签名。
	const template = classic ? 'android-uniapp' : 'android'
	const android = classic
		? join(local, 'android-uniapp')
		: join(workspace, process.env.TAO_PACKX_HOME ? '.tao-packx-android' : 'android')
	if (classic || process.env.TAO_PACKX_HOME)
		cpSync(join(root, template), android, {
			recursive: true,
			filter: (path) => !/[\\/](build|\.gradle|\.kotlin)$/.test(path)
		})
	if (classic) copyFileSync(join(root, 'android/icons.gradle'), join(android, 'icons.gradle'))
	run(
		java,
		[
			'-javaagent:' + gradleFiles[2],
			'-jar',
			gradleFiles[0],
			':app:assembleRelease',
			'--console=plain',
			'-PresourcesDir=' + resources,
			'-PnativeDir=' + nativeDir,
			'-PpackageName=' + packageName,
			...(classic ? [] : ['-PvaporSdk=' + resolve(sdk)]),
			// 七牛推流 JAR 仍引用 android.arch.lifecycle 和旧版 Support 库。
			...(!classic && native.modules.includes('uni-live-pusher')
				? ['-Pandroid.enableJetifier=true']
				: []),
			// 5.42 两个无资源定位库都声明 io.dcloud.nativeresouce，保留合并器的警告。
			...(!classic &&
			tool.version === '5.42.2026123009-alpha' &&
			native.sdkFiles.includes('uni-location-amap-release.aar') &&
			native.sdkFiles.includes('uni-location-tencent-release.aar')
				? ['-Pandroid.uniquePackageNames=false']
				: []),
			...(values.online ? [] : ['--offline']),
			...(values.sign ? ['-PownSigning=true'] : [])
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
	const apk = join(build, 'outputs/apk/release/app-release.apk')
	process.send?.({ step: 3 })
	console.log('[3/3] 校验签名、对齐、启动入口、插件注册和资源')
	if (!classic) verifyRegistration(nativeDir, native.plugins, native.ad, native.sdkFiles)
	const report = run(
		java,
		['-jar', join(tools, 'lib/apksigner.jar'), 'verify', '--verbose', '--print-certs', apk],
		{
			stdio: ['ignore', 'pipe', 'inherit']
		}
	)
	const log = join(build, 'signature.log')
	writeFileSync(log, report)
	const warnings = report.match(/^WARNING: META-INF\/.*not protected by signature.*$/gm) ?? []
	console.log(
		report
			.replace(/^(WARNING: META-INF\/.*not protected by signature.*|Signer #.*)$/gm, '')
			.trim()
	)
	if (classic || !values.sign) {
		const sha1 = report.match(/Signer #1 certificate SHA-1 digest: ([\da-f]+)/i)?.[1]
		if (sha1)
			console.log(
				classic ? '请核对 DCloud AppKey 绑定信息' : '测试签名',
				manifest.id,
				packageName,
				'证书 SHA1',
				sha1.toUpperCase().match(/../g).join(':')
			)
	}
	if (warnings.length)
		console.warn('v1 签名未覆盖 ' + warnings.length + ' 个 META-INF 元数据条目，详见 ' + log)
	run(zipalign, ['-c', '-P', '16', '4', apk])
	const badging = run(aapt2, ['dump', 'badging', apk], { stdio: 'pipe' })
	const xmltree = run(aapt, ['dump', 'xmltree', apk, 'AndroidManifest.xml'], { stdio: 'pipe' })
	verifyAndroidSettings(badging, native)
	verifyDebugBase(xmltree, classic, debugBase)
	if (classic)
		uni.verifyUniApk({
			apk,
			badging,
			manifest,
			packageName,
			native,
			appkey,
			xmltree,
			debugBase
		})
	else
		verifyApk(
			badging,
			run(aapt, ['list', apk], { stdio: 'pipe' }),
			manifest,
			packageName,
			native
		)
	await deliver(
		apk,
		signing,
		{
			badging,
			xmltree,
			signature: report,
			native,
			build,
			cert,
			modules: classic ? inspection.modules : native.modules
		},
		native.skippedPlugins
	)
}

try {
	await main()
} catch (error) {
	console.error(
		process.argv.includes('--check') || process.argv.includes('--check-plugins')
			? '检查失败'
			: '打包失败',
		error.message
	)
	process.exitCode = 1
}
