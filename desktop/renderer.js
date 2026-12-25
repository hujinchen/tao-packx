const api = window.taoPackX
const $ = (id) => document.getElementById(id)
const defaults = await api.defaults()
let saved
try {
	saved = JSON.parse(localStorage.getItem('preferences') || '{}')
} catch {
	saved = {}
}
const names = ['packageName', 'bundle', 'profile', 'output', 'alias', 'store']
const projects = saved.projects || {}
let projectKey, projectPath
let iconOverrides = {}
const secrets = {
	rememberAppkey: ['appkey'],
	rememberPasswords: ['storePassword', 'keyPassword']
}
const sdks = saved.sdks || {}
const steps = [...document.querySelectorAll('li')]
let state,
	running = false,
	projectData
for (const name of ['project', 'home', 'ide']) $(name).value = saved[name] ?? defaults[name] ?? ''
$('platform').value = saved.platform === 'ios' && defaults.mac ? 'ios' : 'android'
$('platform').querySelector('[value="ios"]').disabled = !defaults.mac
if (!defaults.mac) $('platform').querySelector('[value="ios"]').textContent = 'iOS（需 macOS）'
$('version').textContent = 'Tao PackX ' + defaults.version
let home = $('home').value
let ide = $('ide').value
function updatePackageMode() {
	const base = $('debugBase').checked
	const ios = $('platform').value === 'ios'
	$('outputFields').hidden = $('outputFields').disabled = base
	$('baseHint').hidden = !base
	$('baseHint').textContent =
		'仅供 HBuilderX 真机调试。将覆盖项目 unpackage/debug 下的同名基座。' +
		(ios ? '请使用可在真机安装的描述文件，Safari 调试需开发证书。' : '')
	steps[1].textContent = base ? '生成自定义调试基座' : ios ? '构建并签名 IPA' : '构建 Release APK'
	$('reveal').hidden = true
}
const preview = $('iconPreview')
const iconHint = $('iconHint')
let buildIcon
preview.onload = () => (preview.hidden = false)
preview.onerror = () => {
	preview.hidden = true
	iconHint.hidden = false
	iconHint.textContent = '无法读取图标，请检查文件或重新选择。'
}
async function updateIcon() {
	const platform = $('platform').value
	const manifest = projectData?.icons[platform]
	const custom = iconOverrides[platform]
	const fallback = manifest?.preview || (projectData?.tao ? 'static/image/tao-logo.png' : '')
	const path = custom || fallback
	// 仅单图覆盖时传 --icon，自动模式由打包引擎读取各尺寸。
	buildIcon = custom || (manifest?.preview ? '' : fallback)
	$('icon').title = path
	$('iconName').textContent = custom ? '自定义图标' : path ? '使用项目图标' : '使用默认图标'
	$('iconSource').textContent =
		!custom && manifest?.preview
			? 'manifest.json'
			: path
				? path.split(/[\\/]/).at(-1)
				: 'PNG / JPEG'
	$('pickIcon').textContent = path ? '更换' : '选择'
	$('resetIcon').hidden = !custom
	$('resetIcon').textContent = fallback ? '恢复项目图标' : '恢复默认图标'
	const missing = !custom && manifest?.missing
	iconHint.hidden = !missing?.length
	iconHint.title = missing ? missing.join('\n') : ''
	if (missing?.length) {
		const name = missing[0].split(/[\\/]/).at(-1)
		iconHint.textContent =
			name +
			(missing.length > 1 ? ' 等 ' + missing.length + ' 个图标' : '') +
			' 缺失或格式不支持，' +
			(path ? '将用可用图标补齐。' : '将使用默认图标。')
	}
	preview.hidden = true
	preview.removeAttribute('src')
	if (path) preview.src = await api.iconUrl(projectPath, path)
}
$('pickIcon').onclick = async () => {
	const selected = await api.pick('icon', $('icon').title)
	if (!selected) return
	iconOverrides[$('platform').value] = selected
	updateIcon()
	savePreferences()
}
$('resetIcon').onclick = () => {
	delete iconOverrides[$('platform').value]
	updateIcon()
	savePreferences()
}
function updatePlatform() {
	$('allowMissingPlugins').checked = false
	const ios = $('platform').value === 'ios'
	$('iosFields').hidden = $('iosFields').disabled = !ios
	for (const id of ['androidPackage', 'androidSigning']) $(id).hidden = $(id).disabled = ios
	$('revealLabel').textContent = ios ? '查看 IPA' : '查看 APK'
	updatePackageMode()
	$('environmentHint').textContent = ios
		? projectData?.projectType === 'uni-app'
			? '需使用匹配 HBuilderX 的 DCloud iOS 离线 SDK，并安装 Xcode 与 CocoaPods。'
			: '需安装 Xcode 并签名。Vapor SDK 由 Tao PackX 准备。'
		: projectData?.projectType === 'uni-app'
			? 'Android Studio 可选。需准备匹配 HBuilderX 的 DCloud Android 离线 SDK。'
			: '工具链、缓存和测试密钥保存在工作目录的 .local 下。'
	updateClassicFields()
	updateIcon()
}
$('platform').onchange = async () => {
	updatePlatform()
	savePreferences()
	restoreSecret('rememberAppkey')
	log((await check()) + '\n')
}
updatePlatform()
function config() {
	const values = Object.fromEntries(names.map((name) => [name, $(name).value.trim()]))
	return {
		...values,
		icon: buildIcon,
		project: $('project').value.trim(),
		platform: $('platform').value,
		home,
		ide,
		online: $('online').checked,
		debugBase: $('debugBase').checked,
		projectType: projectData?.projectType || 'uni-app-x',
		sdks
	}
}
function savePreferences() {
	const { project, platform, online, ...values } = config()
	if (projectKey && project === projectPath) {
		saved.project = project
		projects[projectKey] = Object.fromEntries(names.map((id) => [id, values[id]]))
		Object.assign(projects[projectKey], { sign: $('sign').checked, online, iconOverrides })
	}
	localStorage.setItem(
		'preferences',
		JSON.stringify({ project: saved.project, platform, home, ide: saved.ide, sdks, projects })
	)
}
function secretScope(id) {
	if (!projectKey) return ''
	if (id === 'rememberAppkey')
		return projectData.projectType === 'uni-app'
			? JSON.stringify([projectKey, $('platform').value, id])
			: ''
	return $('sign').checked && $('store').value.trim() && $('alias').value.trim()
		? JSON.stringify([projectKey, id, $('store').value.trim(), $('alias').value.trim()])
		: ''
}
async function restoreSecret(id) {
	const scope = secretScope(id)
	const box = $(id)
	box.checked = false
	box.disabled = !scope
	for (const field of secrets[id]) $(field).value = ''
	if (!scope) return
	try {
		const values = await api.credentials(scope)
		if (scope !== secretScope(id) || !values || secrets[id].some((field) => $(field).value))
			return
		for (const field of secrets[id]) $(field).value = values[field]
		box.checked = true
	} catch {
		log('无法读取本机加密配置，请重新填写并勾选记住。\n')
	}
}
async function saveSecret(id) {
	const scope = secretScope(id)
	if (!scope) return
	const remember = $(id).checked
	const values = Object.fromEntries(secrets[id].map((key) => [key, $(key).value]))
	try {
		await api.credentials(scope, remember ? values : null)
	} catch {
		if (scope !== secretScope(id)) return
		$(id).checked = !remember
		const message = remember
			? '系统加密保存失败，请手动填写。'
			: '删除已保存的凭据失败，请重试。'
		status(message, 'failed')
		log(message + '\n')
	}
}
function updateSigning() {
	const own = $('sign').checked
	$('keys').hidden = $('keys').disabled = !own
	$('signHint').hidden = projectData?.projectType !== 'uni-app'
	$('signHint').textContent = own
		? '请使用申请 AppKey 时登记的证书。打包后可在日志中核对 SHA1。'
		: '测试签名也要匹配 AppKey。若登记的是自有证书，请切换到「自有签名」，否则应用启动时会报错。'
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

function renderPlugins({ plugins = [], uts, modules, blocked, warnings = 0, error }) {
	$('pluginPlatform').textContent = $('platform').value === 'ios' ? 'iOS' : 'Android'
	const summary = []
	if (blocked) summary.push(error ? '检测失败' : blocked + ' 项待处理')
	if (warnings) summary.push(warnings + ' 项提醒')
	const risk = $('allowMissingPlugins')
	risk.disabled = !!error || !summary.length || plugins.some((p) => p.issue && !p.skippable)
	if (risk.disabled) risk.checked = false
	$('pluginSummary').textContent = risk.checked
		? '风险打包 · 本次跳过缺失插件'
		: '插件预检 · ' + (summary.join('，') || '未发现阻断项')
	$('pluginCheck').className = summary.length ? 'attention' : ''
	$('closePlugins').textContent = blocked && !risk.checked ? '返回' : '完成'
	$('closePlugins').classList.toggle('primary', !summary.length || risk.checked)

	for (const id of ['missingPlugins', 'utsList', 'localList']) $(id).replaceChildren()
	$('nativeIssues').hidden = !blocked
	$('encryptedPlugins').hidden = !warnings
	$('pluginReady').hidden = !!summary.length
	const local = $('localPlugins')
	if (error) {
		$('nativeTitle').textContent = '无法完成预检'
		$('nativeHint').textContent = error
		local.hidden = true
		return
	}
	$('nativeTitle').textContent = blocked + ' 个原生插件需要处理'
	$('nativeHint').textContent = plugins.some((p) => p.skippable)
		? '免费插件从市场下载离线包，解压后导入。付费插件请向作者索取授权离线包。'
		: '请修正下方配置，或重新导入完整的离线包。'
	$('utsTitle').textContent = warnings + ' 个加密 UTS 插件'
	$('readyHint').textContent = uts.length
		? '打包时会检查 HBuilderX 导出的 UTS 原生入口。'
		: plugins.length
			? '已找到原生库和注册配置。'
			: '当前平台没有需要导入的第三方插件。'
	const count = plugins.length + uts.length - blocked - warnings
	local.hidden = !count && !modules.length
	local.open = !summary.length
	$('localSummary').textContent = [
		count && '本地插件 ' + count,
		modules.length && '官方模块 ' + modules.length
	]
		.filter(Boolean)
		.join(' · ')

	function row(list, title, detail, marketId) {
		const item = $('pluginRow').content.firstElementChild.cloneNode(true)
		item.querySelector('b').textContent = title
		item.querySelector('p').textContent = detail
		const market = item.querySelector('.market')
		if (marketId) {
			market.title = '在 DCloud 插件市场查看 ' + marketId
			market.onclick = () => managePlugin('market', marketId)
		} else market.remove()
		$(list).append(item)
		return item
	}
	for (const { id, name, cloud, issue, imported, skippable } of plugins) {
		const detail = []
		if (name !== id) detail.push(id)
		if (issue) {
			if (cloud) detail.push('云端插件')
			detail.push(skippable ? '缺少离线包' : issue)
		} else detail.push(imported ? '已导入工作目录' : '使用项目内插件')
		const item = row(
			issue ? 'missingPlugins' : 'localList',
			name,
			detail.join(' · '),
			issue && id
		)
		const button = document.createElement('button')
		button.className = 'bundle'
		button.textContent = imported ? '移除副本' : '导入离线包'
		if (!imported)
			button.title = '选择含 package.json 和 ' + $('platform').value + '/ 的授权离线包目录'
		button.onclick = () => managePlugin(imported ? 'remove' : 'import', id)
		item.append(button)
	}
	for (const { id, encrypted } of uts) {
		if (encrypted) row('utsList', id, 'uni_modules/' + id + '/', id)
		else row('localList', id, 'UTS · 打包时检查原生入口')
	}
	if (modules.length) row('localList', '已声明的官方模块', modules.join('、'))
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
		if (action === 'market') return
		await check()
	} catch (error) {
		$('pluginFeedback').textContent = error.message.replace(/^.*?Error: /, '')
	}
}
$('pluginCheck').onclick = () => {
	$('pluginFeedback').textContent = ''
	$('pluginDialog').showModal()
	$('pluginList').scrollTop = 0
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
		$('pluginFeedback').textContent = error.message.replace(/^.*?Error: /, '')
		if (!state.builder) {
			const settings = document.createElement('button')
			settings.textContent = '打开环境设置'
			settings.onclick = () => {
				$('pluginDialog').close()
				$('preferences').click()
			}
			$('pluginFeedback').append(settings)
		}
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
						: values.debugBase
							? '生成调试基座'
							: '开始打包'
	$('start').type = ready && !state.blocked ? 'submit' : 'button'
	showBuilder(state)
	$('start').disabled = running
	if (state.blocked) return report.error || '插件预检未通过，请在「管理插件」中处理后再打包。'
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
async function readProject() {
	const path = $('project').value.trim()
	$('start').disabled = true
	let error
	const data = await api.project(path).catch((e) => {
		error = e.message.replace(/^.*?Error: /, '')
	})
	if ($('project').value.trim() !== path) return
	projectData = data
	projectPath = path
	projectKey = data ? JSON.stringify([path, data.appid, data.projectType]) : ''
	const previous =
		projects[projectKey] || (!saved.projects && saved.project === path ? saved : {})
	const oldIcon = data?.tao && previous.icon === 'static/image/tao-logo.png' ? '' : previous.icon
	iconOverrides = previous.iconOverrides ?? { android: oldIcon, ios: oldIcon }
	const initial = {
		packageName: data?.packageName,
		bundle: data?.bundle,
		output: defaults.output
	}
	for (const id of names) $(id).value = previous[id] ?? initial[id] ?? ''
	$('online').checked = previous.online ?? true
	$(previous.sign ? 'sign' : 'test').checked = true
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
	updateSigning()
	if (data) {
		saved.projects = projects
		savePreferences()
	}
	const [hint] = await Promise.all([
		check(),
		restoreSecret('rememberAppkey'),
		restoreSecret('rememberPasswords')
	])
	log((error || hint) + '\n')
}
$('project').oninput = () => $('project').setCustomValidity('')
$('project').onchange = readProject
for (const picker of document.querySelectorAll('.picker')) {
	const field = picker.querySelector('input')
	const button = document.createElement('button')
	button.type = 'button'
	button.title =
		field.id === 'ide' ? '选择开发工具' : '选择' + field.labels[0].firstChild.textContent
	button.innerHTML = '<svg><use href="#folder"/></svg>'
	button.onclick = async () => {
		const selected = await api.pick(field.id, field.value)
		if (!selected || selected === field.value) return
		field.value = selected
		field.dispatchEvent(new Event('change', { bubbles: true }))
		if (field.id === 'home') field.oninput()
	}
	picker.append(button)
}
function updateClassicFields() {
	const classic = projectData?.projectType === 'uni-app'
	$('classicFields').hidden = $('classicFields').disabled = !classic
	$('ideLabel').textContent = classic ? 'HBuilderX' : 'HBuilder V / HBuilderX'
	$('appkeyHint').textContent =
		$('platform').value === 'ios'
			? '请核对申请 AppKey 时登记的 AppID 和 Bundle ID。'
			: 'AppID ' +
				(projectData?.appid || '未填写') +
				'、Android 包名和签名证书 SHA1 必须与申请 AppKey 时登记的信息一致。'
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
	savePreferences()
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
	savePreferences()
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
$('form').oninput = ({ target }) => {
	if (names.includes(target.id)) savePreferences()
}
$('form').onchange = ({ target }) => {
	const { id } = target
	if (target.name === 'packageMode') {
		updatePackageMode()
		void check()
	}
	if (target.name === 'sign') updateSigning()
	if (target.name === 'sign' || id === 'online' || names.includes(id)) savePreferences()
	if (target.name === 'sign' || id === 'store' || id === 'alias')
		restoreSecret('rememberPasswords')
	for (const [box, fields] of Object.entries(secrets))
		if (id === box || ($(box).checked && fields.includes(id))) void saveSecret(box)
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
	savePreferences()
	if (values.projectType === 'uni-app') {
		values.sdk = state.sdk
		if (!setup) {
			values.allowMissingPlugins = state.allowMissing
			$('allowMissingPlugins').checked = false
			values.appkey = $('appkey').value.trim()
			if (!$('rememberAppkey').checked) $('appkey').value = ''
		}
	}
	if (!setup && values.platform === 'android' && $('sign').checked) {
		Object.assign(values, {
			sign: true,
			storePassword: $('storePassword').value,
			keyPassword: $('keyPassword').value
		})
		if (!$('rememberPasswords').checked) $('storePassword').value = $('keyPassword').value = ''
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
		await Promise.all(Object.keys(secrets).map(saveSecret))
		const result = await api.run(action, values)
		if (result.workspaceError) {
			status('工作目录不可写，请查看运行日志中的解决办法', 'failed')
			log(
				`当前工作目录没有写入权限。\n${result.workspaceError}\n\n` +
					'请任选一种方式处理后重试。\n' +
					'1. 在「环境设置」中更换工作目录。\n' +
					'2. 为当前用户授予工作目录的修改权限。\n' +
					(defaults.mac
						? ''
						: '3. 退出 Tao PackX，右键点击应用图标，选择「以管理员身份运行」。\n')
			)
		} else if (result.canceled) {
			status('已取消打包，缺失插件详见日志')
		} else if (result.ok) {
			status(
				setup
					? '工具链已就绪'
					: values.debugBase
						? result.risk
							? '调试基座已生成，请核对风险打包日志'
							: '调试基座已生成，校验通过'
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
await readProject()
