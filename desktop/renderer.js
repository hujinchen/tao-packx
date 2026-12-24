const api = window.taoPackX
const $ = (id) => document.getElementById(id)
const defaults = await api.defaults()
let saved
try {
	saved = JSON.parse(localStorage.getItem('preferences') || '{}')
} catch {
	saved = {}
}
const names = [
	'project',
	'platform',
	'packageName',
	'bundle',
	'profile',
	'icon',
	'output',
	'home',
	'ide',
	'alias',
	'store'
]
const sdks = saved.sdks || {}
const steps = [...document.querySelectorAll('li')]
let state,
	running = false,
	projectData
for (const name of names) $(name).value = saved[name] ?? defaults[name] ?? ''
$('platform').value = saved.platform === 'ios' && defaults.mac ? 'ios' : 'android'
$('platform').querySelector('[value="ios"]').disabled = !defaults.mac
if (!defaults.mac) $('platform').querySelector('[value="ios"]').textContent = 'iOS（需 macOS）'
$('online').checked = saved.online ?? true
$('version').textContent = 'Tao PackX ' + defaults.version
let home = $('home').value
let ide = $('ide').value
function updatePlatform() {
	$('allowMissingPlugins').checked = false
	const ios = $('platform').value === 'ios'
	$('iosFields').hidden = $('iosFields').disabled = !ios
	for (const id of ['androidPackage', 'androidSigning']) $(id).hidden = $(id).disabled = ios
	$('revealLabel').textContent = ios ? '查看 IPA' : '查看 APK'
	steps[1].textContent = ios ? '构建并签名 IPA' : '构建 Release APK'
	$('environmentHint').textContent = ios
		? projectData?.projectType === 'uni-app'
			? '需使用匹配 HBuilderX 的 DCloud iOS 离线 SDK，并安装 Xcode 与 CocoaPods。'
			: '需安装 Xcode 并签名。Vapor SDK 由 Tao PackX 准备。'
		: projectData?.projectType === 'uni-app'
			? 'Android Studio 可选。需准备匹配 HBuilderX 的 DCloud Android 离线 SDK。'
			: '工具链、缓存和测试密钥保存在工作目录的 .local 下。'
	updateClassicFields()
	$('reveal').hidden = true
}
$('platform').onchange = async () => {
	$('appkey').value = ''
	updatePlatform()
	localStorage.setItem('preferences', JSON.stringify(config()))
	log((await check()) + '\n')
}
updatePlatform()
function config() {
	const values = Object.fromEntries(names.map((name) => [name, $(name).value.trim()]))
	return {
		...values,
		home,
		ide,
		online: $('online').checked,
		projectType: projectData?.projectType || 'uni-app-x',
		sdks
	}
}
function log(text) {
	const area = $('log')
	area.textContent = (
		area.textContent + text.replace(/\x1b\[[0-9;]*m/g, '').replaceAll('\r\n', '\n')
	).slice(-160000)
	area.scrollTop = area.scrollHeight
}
function status(message, type = '') {
	$('message').textContent = message
	$('status').className = type
}

function renderPlugins(report) {
	const list = $('pluginList')
	list.replaceChildren()
	$('pluginPlatform').textContent = $('platform').value === 'ios' ? 'iOS' : 'Android'
	const summary = []
	if (report.blocked) summary.push(report.blocked + ' 项阻断')
	if (report.warnings) summary.push(report.warnings + ' 项提醒')
	$('pluginSummary').textContent = '插件预检 · ' + (summary.join('，') || '未发现阻断项')
	$('pluginCheck').className = summary.length ? 'attention' : ''
	$('allowMissingPlugins').disabled =
		!!report.error ||
		!(report.blocked || report.warnings) ||
		report.plugins.some((p) => p.issue && !p.skippable)
	if ($('allowMissingPlugins').disabled) $('allowMissingPlugins').checked = false
	function row(title, description, level = '') {
		const item = document.createElement('div')
		item.className = 'pluginItem ' + level
		const name = document.createElement('b')
		name.textContent = title
		const detail = document.createElement('p')
		detail.textContent = description
		item.append(name, detail)
		list.append(item)
		return item
	}
	if (report.error) {
		row('无法完成预检', report.error, 'blocked')
		return
	}
	for (const plugin of report.plugins) {
		const origin = plugin.imported ? '已导入工作目录' : '使用项目内插件'
		const item = row(
			plugin.id + (plugin.cloud ? ' · 云端插件' : ''),
			plugin.issue || origin + '，已找到原生库和注册配置。',
			plugin.issue ? 'blocked' : ''
		)
		const button = document.createElement('button')
		button.textContent = plugin.imported ? '移除副本' : '导入离线包'
		button.onclick = () => managePlugin(plugin.imported ? 'remove' : 'import', plugin.id)
		item.append(button)
	}
	for (const { id, encrypted } of report.uts)
		row(
			id + (encrypted ? ' · 加密 UTS' : ' · UTS'),
			encrypted
				? '若参与构建，请将授权源码版放入 uni_modules/' +
						id +
						'/ 后重新导出，或使用云打包。'
				: '构建时按 HBuilderX 本次导出检查原生入口。',
			encrypted ? 'warning' : ''
		)
	row('声明的官方模块', report.modules.join('、') || '无')
}

async function managePlugin(action, id) {
	$('pluginFeedback').textContent = ''
	try {
		if (action)
			await api.plugins({
				project: $('project').value.trim(),
				home,
				platform: $('platform').value,
				action,
				id
			})
		await check()
	} catch (error) {
		$('pluginFeedback').textContent = error.message.replace(/^.*?Error: /, '')
	}
}
$('pluginCheck').onclick = () => {
	$('pluginFeedback').textContent = ''
	$('pluginDialog').showModal()
	managePlugin()
}
$('refreshPlugins').onclick = () => managePlugin()
$('allowMissingPlugins').onchange = () => check()
$('closePlugins').onclick = () => $('pluginDialog').close()
$('openHx').onclick = async () => {
	$('openHx').disabled = true
	$('pluginFeedback').textContent = '正在打开 HBuilderX…'
	try {
		await api.openHx({ ide, project: $('project').value.trim() })
		$('pluginFeedback').textContent = '已请求打开项目，请在 HBuilderX 的「发行」菜单中继续。'
	} catch (error) {
		$('pluginFeedback').textContent =
			error.message.replace(/^.*?Error: /, '') + '。请在环境设置中选择 HBuilderX。'
	} finally {
		$('openHx').disabled = false
	}
}

function showBuilder(environment) {
	const { builder, error, vaporReady } = environment
	$('builderVersion').textContent = builder
		? builder.kind +
			' ' +
			builder.version +
			(error
				? ' · ' + error
				: vaporReady === undefined
					? ''
					: vaporReady
						? ' · Vapor SDK 已就绪'
						: ' · 打包时自动下载匹配的 Vapor SDK')
		: error
}
let checkId = 0
async function check() {
	const request = ++checkId
	$('start').disabled = true
	const ios = $('platform').value === 'ios'
	const values = config()
	const classic = values.projectType === 'uni-app'
	const options = {
		home,
		ide,
		platform: values.platform,
		projectType: values.projectType,
		sdks
	}
	const [environment, report] = await Promise.all([
		api.check(options),
		classic &&
			api
				.plugins({ project: values.project, home, platform: values.platform })
				.catch((e) => ({ error: e.message.replace(/^.*?Error: /, ''), blocked: 1 }))
	])
	if (request !== checkId) return ''
	if (classic) renderPlugins(report)
	const missingSdk = classic && !!environment.builder && !environment.sdkReady
	const allowMissing = classic && $('allowMissingPlugins').checked
	state = {
		...environment,
		missingSdk,
		blocked: report?.blocked && !allowMissing,
		allowMissing
	}
	if (classic) {
		$('sdkHint').textContent = !state.sdkReady
			? state.error
			: '已匹配 HBuilderX ' + state.builder.version
		$('sdk').value = state.sdk || sdks[values.platform] || ''
		if (state.sdkReady && sdks[values.platform] === state.sdk) {
			sdks[values.platform + '@' + state.builder.version] = state.sdk
			delete sdks[values.platform]
		}
	}
	const ready = !state.error && state.tools && !missingSdk
	$('health').className = ready ? 'ready' : 'missing'
	$('health').textContent = ready
		? state.vaporReady === false
			? '待下载 Vapor SDK'
			: '环境就绪'
		: '环境待配置'
	$('start').querySelector('span').textContent = state.blocked
		? '处理插件问题'
		: missingSdk
			? '选择离线 SDK'
			: state.error
				? ios
					? '配置 iOS 环境'
					: '配置开发工具'
				: !state.tools
					? '安装工具链'
					: state.allowMissing
						? '风险打包'
						: '开始打包'
	$('start').type = ready && !state.blocked ? 'submit' : 'button'
	showBuilder(state)
	$('start').disabled = running
	if (state.blocked)
		return report.error || '插件预检未通过，请打开「管理插件」查看问题，或勾选风险打包。'
	if (ready && state.allowMissing) return '风险打包已启用，缺失插件不会接入此 APK/IPA。'
	if (ready && state.vaporReady === false)
		return '首次打包会联网查找并下载与 ' + state.builder.version + ' 匹配的 Vapor SDK。'
	return (
		state.error ||
		(!state.tools
			? ios
				? classic
					? '普通 uni-app 需准备 HBuilderX、iOS 离线 SDK、Xcode 和 CocoaPods。'
					: '首次使用需下载 iOS Vapor SDK，约 742 MB。'
				: '首次使用需联网安装 JDK、Gradle 和 Android SDK，约 900 MB。'
			: missingSdk
				? '请从 DCloud 官方下载页下载并解压匹配的离线 SDK，再选择解压目录。'
				: '环境就绪，等待开始打包。')
	)
}
async function readProject(changed) {
	const path = $('project').value.trim()
	let error
	const data = await api.project(path).catch((e) => {
		error = e.message.replace(/^.*?Error: /, '')
	})
	if ($('project').value.trim() !== path) return
	projectData = data
	if (!saved.ide && (ide === defaults.ide || ide === defaults.hx))
		ide = data?.projectType === 'uni-app' ? defaults.hx : defaults.ide
	$('metadata').textContent = data ? [data.name, data.version].filter(Boolean).join(' · ') : ''
	$('projectType').textContent = data
		? data.projectType === 'uni-app'
			? '项目类型：普通 uni-app（使用 HBuilderX + DCloud 离线 SDK）'
			: '项目类型：uni-app x Vapor（使用 HBuilder V 或 HBuilderX）'
		: ''
	updatePlatform()
	$('project').setCustomValidity(
		error || (path && !data ? '请选择包含 manifest.json 的项目目录' : '')
	)
	if (changed) {
		$('packageName').value = data?.packageName || ''
		$('bundle').value = data?.bundle || ''
		$('icon').value = data?.tao ? 'static/image/tao-logo.png' : ''
		$('appkey').value = ''
	}
	const hint = await check()
	log((error || hint) + '\n')
}
$('project').oninput = () => $('project').setCustomValidity('')
$('project').onchange = () => readProject(true)
for (const picker of document.querySelectorAll('.picker')) {
	const field = picker.querySelector('input')
	const button = document.createElement('button')
	button.type = 'button'
	button.title = '选择' + field.labels[0].firstChild.textContent
	button.innerHTML = '<svg><use href="#folder"/></svg>'
	button.onclick = async () => {
		const selected = await api.pick(field.id, field.value)
		if (!selected || selected === field.value) return
		field.value = selected
		if (field.id === 'sdk' || field.id === 'ide' || field.id === 'home') await field.onchange()
		if (field.id === 'project') await readProject(true)
		if (field.id === 'home') field.oninput()
	}
	picker.append(button)
}
function updateClassicFields() {
	const classic = projectData?.projectType === 'uni-app'
	$('classicFields').hidden = $('classicFields').disabled = !classic
	if (!classic) $('appkey').value = ''
	$('sdk').value = ''
}
$('downloadSdk').onclick = () => api.downloadSdk($('platform').value)
$('appKeyHelp').onclick = () => api.openAppKeyHelp()
$('sdk').onchange = async () => {
	if (projectData?.projectType !== 'uni-app') return
	const target = $('platform').value
	const key = state.builder ? target + '@' + state.builder.version : target
	sdks[key] = $('sdk').value.trim()
	if (state.builder) delete sdks[target]
	localStorage.setItem('preferences', JSON.stringify(config()))
	log((await check()) + '\n')
}
$('preferences').onclick = () => {
	$('home').value = home
	$('ide').value = ide
	showBuilder(state)
	$('install').textContent = state.tools ? '检查工具链' : '安装工具链'
	$('environment').showModal()
}
$('ide').onchange = $('home').onchange = async () => {
	const path = $('ide').value.trim()
	const workspace = $('home').value.trim()
	const preview = await api.check({
		home: workspace,
		ide: path,
		platform: $('platform').value,
		projectType: projectData?.projectType,
		sdks
	})
	if (
		$('environment').open &&
		$('ide').value.trim() === path &&
		$('home').value.trim() === workspace
	)
		showBuilder(preview)
}
$('home').oninput = () => ($('install').textContent = '安装或检查工具链')
$('cancel').onclick = () => $('environment').close()
async function saveEnvironment() {
	home = $('home').value.trim()
	ide = $('ide').value.trim()
	saved.ide = ide
	$('environment').close()
	localStorage.setItem('preferences', JSON.stringify(config()))
	log((await check()) + '\n')
}
$('options').onsubmit = (event) => {
	event.preventDefault()
	saveEnvironment()
}
$('install').onclick = async () => {
	if (!$('options').reportValidity()) return
	await saveEnvironment()
	await run('setup')
}
$('form').onchange = (event) => {
	if (event.target.name !== 'sign') return
	const own = $('sign').checked
	$('keys').hidden = $('keys').disabled = !own
	if (!own) $('storePassword').value = $('keyPassword').value = ''
}
$('sign').onchange = () =>
	requestAnimationFrame(() => ($('fields').scrollTop = $('fields').scrollHeight))
$('start').onclick = (event) => {
	if (state.blocked || state.error || !state.tools || state.missingSdk) {
		event.preventDefault()
		if (state.blocked) $('pluginCheck').click()
		else if (state.missingSdk) $('sdk').nextElementSibling.click()
		else if (state.error) $('preferences').click()
		else run('setup')
	}
}
$('form').onsubmit = (event) => {
	event.preventDefault()
	if ($('start').type === 'submit' && !$('start').disabled) run('build')
}
$('reveal').onclick = () => api.reveal()
$('clearLog').onclick = () => ($('log').textContent = '')
$('copyLog').onclick = async () => {
	await navigator.clipboard.writeText($('log').textContent)
	$('feedback').textContent = '已复制'
	setTimeout(() => ($('feedback').textContent = ''), 1500)
}
api.onProgress(({ text, step }) => {
	if (text) log(text)
	if (step) {
		steps.forEach(
			(item, i) => (item.className = i + 1 < step ? 'done' : i + 1 === step ? 'active' : '')
		)
		status(steps[step - 1].textContent + '…', 'working')
	}
})
async function run(action) {
	if (running) return
	running = true
	const setup = action === 'setup'
	const values = config()
	localStorage.setItem('preferences', JSON.stringify(values))
	if (values.projectType === 'uni-app') {
		values.sdk = state.sdk
		if (!setup) {
			values.allowMissingPlugins = state.allowMissing
			$('allowMissingPlugins').checked = false
			values.appkey = $('appkey').value.trim()
			$('appkey').value = ''
		}
	}
	if (!setup && values.platform === 'android' && $('sign').checked) {
		Object.assign(values, {
			sign: true,
			storePassword: $('storePassword').value,
			keyPassword: $('keyPassword').value
		})
		$('storePassword').value = $('keyPassword').value = ''
	}
	$('reveal').hidden = true
	$('start').disabled = $('fields').disabled = $('preferences').disabled = true
	$('platform').disabled = true
	$('log').textContent = ''
	$('start').querySelector('span').textContent = setup ? '正在准备环境…' : '正在打包…'
	steps.forEach((item) => (item.className = ''))
	status(setup ? '正在检查和安装工具链…' : '正在检查打包配置…', 'working')
	const begin = Date.now()
	function tick() {
		const t = Math.floor((Date.now() - begin) / 1000)
		$('timer').textContent = [Math.floor(t / 60), t % 60]
			.map((n) => String(n).padStart(2, '0'))
			.join(':')
	}
	tick()
	const clock = setInterval(tick, 1000)
	try {
		const result = await api.run(action, values)
		if (result.ok) {
			status(
				setup
					? '工具链已就绪'
					: result.file?.includes('-risk')
						? '风险包完成，基础校验通过'
						: '打包完成，校验通过',
				'success'
			)
			if (!setup) {
				steps.forEach((item) => (item.className = 'done'))
				$('reveal').hidden = false
				$('reveal').title = result.file
			}
		} else {
			status(setup ? '安装失败，请查看日志' : '打包失败，请查看日志', 'failed')
		}
	} catch (error) {
		log(error.message.replace(/^.*?Error: /, '') + '\n')
		status('请检查配置后重试', 'failed')
	} finally {
		clearInterval(clock)
		tick()
		steps.forEach((item) => item.classList.remove('active'))
		$('fields').disabled = $('preferences').disabled = running = false
		$('platform').disabled = false
		const hint = await check()
		if (setup && state.error) log(hint + '\n')
	}
}
await readProject(false)
