import { diagnose, installHint } from './diagnosis.mjs'

const api = window.taoPackX
const $ = (id) => document.getElementById(id)
const defaults = await api.defaults()
let saved
try {
	saved = JSON.parse(localStorage.getItem('preferences') || '{}')
} catch {
	saved = {}
}
const names = ['packageName', 'profile', 'output', 'alias', 'store']
const projects = saved.projects || {}
let recentProjects = saved.recentProjects || []
let projectKey, projectPath
let certificate, certificateRequest
let iconOverrides = {}
const secrets = {
	rememberAppkey: ['appkey'],
	rememberPasswords: ['storePassword', 'keyPassword']
}
const sdks = saved.sdks || {}
const steps = [...document.querySelectorAll('li')]
const logArea = $('log')
const visibleLog = document.createTextNode('')
logArea.append(visibleLog)
const logLimit = 160000
let taskOutput = ''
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
	$('outputFields').disabled = base
	$('outputPicker').hidden = base
	$('baseHint').hidden = !base
	$('baseHint').textContent =
		'仅供 HBuilderX 真机调试。将覆盖项目 unpackage/debug 下的同名基座。' +
		(ios ? '请使用可在真机安装的描述文件，Safari 调试需开发证书。' : '')
	steps[1].textContent = base ? '生成自定义调试基座' : ios ? '构建并签名 IPA' : '构建 Release APK'
	resetResults()
	$('timer').textContent = '00:00'
	visibleLog.data = ''
	steps.forEach((item) => (item.className = ''))
	status('等待开始')
	if (state) updateStart()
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

function showCertificate(cert, message = '', warning = false) {
	certificateRequest = undefined
	certificate = cert
	$('certificateHint').hidden = !message
	$('certificateHint').textContent = message
	$('certificateHint').classList.toggle('warning', warning)
	$('generateTest').hidden = cert !== null || !!message || $('sign').checked
	$('certificateDetails').hidden = !cert
	if (cert) {
		const expires = new Date(cert.validTo)
		const expired = expires < Date.now()
		$('certificateExpiry').classList.toggle('warning', expired)
		$('certificateExpiry').textContent =
			'证书指纹 · ' +
			(expired ? '已过期 ' : '有效期至 ') +
			expires.toLocaleDateString('zh-CN')
		$('fingerprints').textContent = `SHA1  ${cert.sha1}\nSHA256  ${cert.sha256}`
	}
}
$('generateTest').onclick = () => updateCertificate(true)
$('generateStore').onclick = () => {
	$('storeError').textContent = ''
	$('storeDialog').showModal()
}
$('cancelStore').onclick = () => $('storeDialog').close()
$('storeDialog').oncancel = (event) => {
	if ($('storeFields').disabled) event.preventDefault()
}
$('storeDialog').onclose = () => $('storeForm').reset()
$('storeForm').onsubmit = async (event) => {
	event.preventDefault()
	const alias = $('newAlias').value.trim()
	const password = $('newPassword').value
	if (password !== $('repeatPassword').value) {
		$('storeError').textContent = '两次输入的密码不一致。'
		$('repeatPassword').focus()
		return
	}
	$('storeError').textContent = ''
	$('storeFields').disabled = true
	$('saveStore').textContent = '正在生成…'
	try {
		const store = await api.createStore(home, alias, password)
		if (!store) return
		$('store').value = store
		$('alias').value = alias
		$('storePassword').value = $('keyPassword').value = password
		$('rememberPasswords').checked = false
		$('rememberPasswords').disabled = !projectKey
		savePreferences()
		$('storeDialog').close()
		$('certificateDetails').open = true
		await updateCertificate()
		$('certificateDetails').scrollIntoView({ block: 'nearest' })
	} catch (error) {
		$('storeError').textContent = error.message.replace(/^.*?Error: /, '')
	} finally {
		$('storeFields').disabled = false
		$('saveStore').textContent = '生成并保存'
	}
}
async function updateCertificate(create = false) {
	if (!projectData || $('platform').value !== 'android') return showCertificate()
	const signing = $('sign').checked && {
		store: $('store').value.trim(),
		alias: $('alias').value.trim(),
		storePassword: $('storePassword').value
	}
	if (signing && (!signing.store || !signing.alias || !signing.storePassword))
		return showCertificate(null, '填好签名文件、别名和证书库密码后自动读取证书。')
	showCertificate(null, create ? '正在生成测试签名…' : '正在读取证书…')
	const request = api.androidCertificate(home, signing, create)
	certificateRequest = request
	try {
		const cert = await request
		if (request !== certificateRequest) return
		showCertificate(cert)
		if (create) $('certificateDetails').open = true
	} catch (error) {
		if (request === certificateRequest)
			showCertificate(null, error.message.replace(/^.*?Error: /, ''), true)
	}
}
const bundle = $('bundle')
const bundlePattern = new RegExp('^' + bundle.pattern + '$')
let manualBundle, bundleDefault, profileTask
async function updateProfile() {
	const path = $('profile').value.trim()
	const project = projectData?.bundle || ''
	const source = $('bundleSource')
	const hint = $('bundleHint')
	profileTask = undefined
	bundleDefault = ''
	bundle.readOnly = true
	bundle.value = project
	bundle.placeholder = '选择描述文件后自动识别'
	source.textContent = project ? '来自项目' : ''
	$('resetBundle').hidden = hint.hidden = true
	hint.textContent = ''
	if (!path || $('platform').value !== 'ios') return

	source.textContent = '正在识别…'
	let error
	const task = api.profileBundle(path).catch((e) => {
		error = e.message.replace(/^.*?Error: /, '')
	})
	profileTask = task
	const pattern = await task
	if (task !== profileTask) return
	if (error) {
		source.textContent = project ? '来自项目' : ''
		hint.classList.add('warning')
		hint.hidden = false
		hint.textContent = error
		return
	}
	if (!pattern.endsWith('*')) {
		bundle.value = pattern
		source.textContent = '来自描述文件'
		hint.hidden = !project || project === pattern
		hint.classList.add('warning')
		if (!hint.hidden)
			hint.textContent = `项目配置为 ${project}，打包将使用描述文件中的 ${pattern}。`
		return
	}
	const prefix = pattern.slice(0, -1)
	const matches = (id) => id?.startsWith(prefix) && bundlePattern.test(id)
	bundleDefault = matches(project) ? project : ''
	bundle.value = matches(manualBundle) ? manualBundle : bundleDefault
	bundle.readOnly = false
	bundle.placeholder = '例如 ' + (prefix || 'com.example.') + 'demo'
	source.textContent = '通配符 · 可编辑'
	const conflict = project && !bundleDefault
	hint.classList.toggle('warning', !!conflict)
	hint.hidden = false
	hint.textContent =
		(conflict ? `项目配置 ${project} 不匹配。` : '') +
		(prefix ? `请填写符合 ${pattern} 的 Bundle ID。` : '请填写具体的 Bundle ID。')
	$('resetBundle').hidden = !bundleDefault || bundle.value === bundleDefault
}
$('profile').oninput = () => {
	updatePackageMode()
	updateProfile()
}
function updatePlatform() {
	$('allowMissingPlugins').checked = false
	const ios = $('platform').value === 'ios'
	$('iosFields').hidden = $('iosFields').disabled = !ios
	for (const id of ['androidPackage', 'androidSigning', 'signDetails'])
		$(id).hidden = $(id).disabled = ios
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
	updateProfile()
}
$('platform').onchange = async () => {
	updatePlatform()
	updateCertificate()
	savePreferences()
	restoreSecret('rememberAppkey')
	log((await check()) + '\n')
}
updatePlatform()
function config() {
	const values = Object.fromEntries(names.map((name) => [name, $(name).value.trim()]))
	if (values.packageName === projectData?.packageName || !values.packageName)
		delete values.packageName
	return {
		...values,
		bundle: bundle.value.trim(),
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
		const name = $('packageName').value.trim()
		$('packageSource').textContent = !name ? '' : values.packageName ? '自定义' : '自动生成'
		$('resetPackage').hidden = !projectData.packageName || name === projectData.packageName
		saved.project = project
		projects[projectKey] = Object.fromEntries(names.map((id) => [id, values[id]]))
		Object.assign(projects[projectKey], {
			bundle: manualBundle,
			sign: $('sign').checked,
			online,
			iconOverrides
		})
	}
	localStorage.setItem(
		'preferences',
		JSON.stringify({
			project: saved.project,
			platform,
			home,
			ide: saved.ide,
			sdks,
			projects,
			recentProjects
		})
	)
}
function renderRecentProjects() {
	const select = $('recentProjects')
	select.replaceChildren(
		new Option('选择最近使用的项目', ''),
		...recentProjects.map(({ path, name }) => {
			const option = document.createElement('option')
			option.value = path
			option.textContent = `${name} · ${path}`
			return option
		})
	)
	$('recentRow').hidden = !recentProjects.length
	select.value = recentProjects.some(({ path }) => path === projectPath) ? projectPath : ''
}
$('resetPackage').onclick = () => {
	$('packageName').value = projectData.packageName
	savePreferences()
}
bundle.oninput = () => {
	const id = bundle.value.trim()
	manualBundle = id && id !== bundleDefault ? id : undefined
	$('resetBundle').hidden = !bundleDefault || id === bundleDefault
	savePreferences()
}
$('resetBundle').onclick = () => {
	bundle.value = bundleDefault
	bundle.oninput()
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
		? '请使用申请 AppKey 时登记的证书，可展开「证书指纹」核对 SHA1。'
		: '测试签名也要匹配 AppKey。首次申请可先安装工具链，生成测试签名并查看 SHA1。若已绑定自有证书，请切换到「自有签名」。'
}
function log(text) {
	const chunk = text.replace(/\x1b\[[0-9;]*m/g, '').replaceAll('\r\n', '\n')
	// 任务失败时仍需根据清屏前的输出给出提示。
	if (running) taskOutput = (taskOutput + chunk).slice(-logLimit)
	visibleLog.appendData(chunk)
	if (visibleLog.length > logLimit) visibleLog.deleteData(0, visibleLog.length - logLimit)
	logArea.scrollTop = logArea.scrollHeight
}
function status(message, type = '') {
	$('download').hidden = true
	$('message').textContent = message
	$('status').className = type
}

function renderPlugins({
	plugins = [],
	uts,
	modules,
	blocked,
	moduleIssues = [],
	warnings = 0,
	error
}) {
	$('pluginPlatform').textContent = $('platform').value === 'ios' ? 'iOS' : 'Android'
	const summary = []
	if (blocked) summary.push(error ? '检测失败' : blocked + ' 项待处理')
	if (warnings) summary.push(warnings + ' 项提醒')
	const risk = $('allowMissingPlugins')
	risk.disabled =
		!!error ||
		moduleIssues.length > 0 ||
		!summary.length ||
		plugins.some((p) => p.issue && !p.skippable)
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
	$('nativeTitle').textContent = blocked + ' 项需要处理'
	$('nativeHint').textContent = moduleIssues.length
		? '请调整项目模块配置，或改用 HBuilderX 云打包。'
		: plugins.some((p) => p.skippable)
			? '免费插件从市场下载离线包，解压后导入。付费插件请向作者索取授权离线包。'
			: '请修正下方配置，或重新导入完整的离线包。'
	$('utsTitle').textContent = warnings + ' 个加密 UTS 插件'
	$('readyHint').textContent = uts.length
		? '打包时会检查 HBuilderX 导出的 UTS 原生入口。'
		: plugins.length
			? '已找到原生库和注册配置。'
			: '当前平台没有需要导入的第三方插件。'
	const count = plugins.filter((p) => !p.issue).length + uts.length - warnings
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
	for (const issue of moduleIssues) row('missingPlugins', '模块兼容性', issue)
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
			(environment.iosTools ? ' · ' + environment.iosTools : '') +
			(error
				? ' · ' + (environment.sdkHint || error)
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
	$('preflight').disabled = $('start').disabled = true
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
			? state.sdkHint || state.error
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
	updateStart()
	$('start').type = ready && !state.blocked ? 'submit' : 'button'
	showBuilder(state)
	$('start').disabled = running || !!projectData?.vaporIssue
	$('preflight').disabled = $('start').disabled || !projectData
	if (projectData?.vaporIssue) return projectData.vaporIssue
	if (state.blocked) return report.error || '插件预检未通过，请在「管理插件」中处理后再打包。'
	if (ready && state.allowMissing) return '风险打包已启用，缺失插件不会接入此 APK/IPA。'
	if (ready && state.vaporReady === false)
		return '首次打包会联网查找并下载与 ' + state.builder.version + ' 匹配的 Vapor SDK。'
	return (
		state.error ||
		(!state.tools
			? '首次使用需联网安装 JDK、Gradle 和 Android SDK，约 900 MB。'
			: '环境就绪，等待开始打包。')
	)
}
function updateStart() {
	$('start').querySelector('span').textContent = state.blocked
		? '处理插件问题'
		: state.missingSdk
			? '选择离线 SDK'
			: state.error
				? $('platform').value === 'ios'
					? '配置 iOS 环境'
					: '配置开发工具'
				: !state.tools
					? '安装工具链'
					: state.allowMissing
						? '风险打包'
						: $('debugBase').checked
							? '生成调试基座'
							: '开始打包'
}
async function readProject() {
	const path = $('project').value.trim()
	if ($('recentProjects').value !== path) $('recentProjects').value = ''
	$('preflight').disabled = $('start').disabled = true
	let error
	const data = await api.project(path).catch((e) => {
		error = e.message.replace(/^.*?Error: /, '')
	})
	if ($('project').value.trim() !== path) return
	projectData = data
	projectPath = path
	$('certificateDetails').open = false
	$('packageSource').textContent = ''
	$('resetPackage').hidden = true
	$('resetPackage').title = data?.packageName || ''
	$('resetBundle').title = data?.bundle || ''
	$('resetBundle').textContent = '与项目不同 · 恢复项目配置'
	projectKey = data ? JSON.stringify([path, data.appid, data.projectType]) : ''
	const previous =
		projects[projectKey] || (!saved.projects && saved.project === path ? saved : {})
	manualBundle = previous.bundle
	const oldIcon = data?.tao && previous.icon === 'static/image/tao-logo.png' ? '' : previous.icon
	iconOverrides = previous.iconOverrides ?? { android: oldIcon, ios: oldIcon }
	const initial = {
		packageName: data?.packageName,
		output: defaults.output
	}
	for (const id of names) $(id).value = previous[id] || initial[id] || ''
	showCertificate()
	$('generateStore').disabled = !data
	$('online').checked = previous.online ?? true
	$(previous.sign ? 'sign' : 'test').checked = true
	if (!saved.ide && (ide === defaults.ide || ide === defaults.hx))
		ide = data?.projectType === 'uni-app' ? defaults.hx : defaults.ide
	$('metadata').textContent = data ? [data.name, data.version].filter(Boolean).join(' · ') : ''
	$('projectType').textContent = data
		? data.projectType === 'uni-app'
			? '项目类型：普通 uni-app（使用 HBuilderX + DCloud 离线 SDK）'
			: data.vapor
				? '项目类型：uni-app x Vapor（使用 HBuilder V 或 HBuilderX）'
				: '项目类型：uni-app x · ' +
					(data.vaporIssue || '仅支持 Vapor 字节码，导出后确认编译模式。')
		: ''
	updatePlatform()
	$('project').setCustomValidity(
		error || (path && !data ? '请选择包含 manifest.json 的项目目录' : '')
	)
	updateSigning()
	if (data) {
		recentProjects = [
			{ path, name: data.name || path.split(/[\\/]/).filter(Boolean).at(-1) },
			...recentProjects.filter((recent) => recent.path !== path)
		].slice(0, 5)
		renderRecentProjects()
		saved.projects = projects
		savePreferences()
	} else {
		renderRecentProjects()
	}
	restoreSecret('rememberPasswords').then(updateCertificate)
	const [hint] = await Promise.all([check(), restoreSecret('rememberAppkey')])
	log((error || hint) + '\n')
}
$('project').oninput = () => $('project').setCustomValidity('')
$('project').onchange = readProject
$('recentProjects').onchange = () => {
	$('project').value = $('recentProjects').value
	readProject()
}
for (const picker of document.querySelectorAll('.picker')) {
	const field = picker.querySelector('input')
	const button = document.createElement('button')
	button.type = 'button'
	button.title =
		field.id === 'ide' ? '选择开发工具' : '选择' + field.labels[0].firstChild.textContent.trim()
	button.setAttribute('aria-label', button.title)
	button.innerHTML = '<svg aria-hidden="true"><use href="#folder"/></svg>'
	button.onclick = async () => {
		const selected = await api.pick(field.id, field.value)
		if (!selected || (selected === field.value && !['project', 'profile'].includes(field.id)))
			return
		field.value = selected
		field.dispatchEvent(
			new Event(field.id === 'profile' ? 'input' : 'change', { bubbles: true })
		)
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
$('closeCache').onclick = () => $('cacheDialog').close()
$('cache').onclick = async () => {
	const path = $('home').value.trim()
	$('cacheHome').textContent = path
	$('cacheDialog').showModal()
	const list = $('cacheList')
	const empty = '当前目录暂无可统计的缓存。'
	const showError = (error) => {
		list.textContent = error.message.replace(/^.*?Error: /, '')
	}
	list.textContent = '正在统计占用…'
	const items = await api.cache(path).catch(showError)
	if (!items || path !== $('cacheHome').textContent) return
	list.textContent = items.length ? '' : empty
	for (const item of items) {
		const row = document.createElement('div')
		const name = document.createElement('span')
		name.textContent = item.label
		name.title = item.id || item.label
		const mb = item.bytes / 1024 / 1024
		row.append(name, mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : Math.ceil(mb) + ' MB')
		if (item.id) {
			const clear = document.createElement('button')
			clear.textContent = '清理'
			clear.setAttribute('aria-label', '清理' + item.label)
			clear.onclick = async () => {
				const removed = await api.cache(path, item.id).catch(showError)
				if (!removed) return
				if (!removed.buildDir) $('openBuild').hidden = true
				row.remove()
				if (!list.children.length) list.textContent = empty
			}
			row.append(clear)
		}
		list.append(row)
	}
}
async function saveEnvironment() {
	home = $('home').value.trim()
	ide = $('ide').value.trim()
	saved.ide = ide
	$('environment').close()
	savePreferences()
	updateCertificate()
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
	if (['store', 'alias', 'storePassword'].includes(target.id)) showCertificate()
	if (names.includes(target.id)) savePreferences()
}
$('form').onchange = ({ target }) => {
	const { id } = target
	if (target.name === 'packageMode') updatePackageMode()
	if (target.name === 'sign') updateSigning()
	if (target.name === 'sign' || id === 'online' || names.includes(id)) savePreferences()
	if (target.name === 'sign' || id === 'store' || id === 'alias') {
		showCertificate()
		restoreSecret('rememberPasswords').then(updateCertificate)
	}
	if (id === 'storePassword') updateCertificate()
	for (const [box, fields] of Object.entries(secrets))
		if (id === box || ($(box).checked && fields.includes(id))) void saveSecret(box)
}
$('preflight').onclick = () => run('check')
$('stop').onclick = async () => {
	$('stop').disabled = true
	status('正在停止任务…', 'working')
	if (!(await api.cancelTask()) && running) {
		$('stop').disabled = false
		status('任务仍在运行，请查看日志', 'working')
	}
}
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
function resetResults() {
	for (const id of ['reveal', 'openBuild', 'artifact', 'installApk', 'diagnosis'])
		$(id).hidden = true
}
function showArtifact({ file, details, skipped }) {
	const { name, appid, identifier, version, code, signing, debugBase, bytes, abis } = details
	const android = file.endsWith('.apk')
	const method = {
		'test': '测试签名',
		'signed': '自有签名',
		'debugging': '开发签名',
		'enterprise': '企业签名',
		'release-testing': 'Ad Hoc',
		'app-store-connect': 'App Store'
	}[signing]
	$('artifactName').textContent = name || appid
	$('artifactSize').textContent =
		(android ? 'APK' : 'IPA') + ' · ' + (bytes / 1024 / 1024).toFixed(1) + ' MB'
	$('artifactId').textContent = (android ? '包名' : 'Bundle ID') + '  ' + identifier
	$('artifactMeta').textContent = [
		'版本 ' + version + ' (' + code + ')',
		debugBase ? '调试基座' : '独立包',
		method
	].join(' · ')
	$('artifactAbis').hidden = !abis?.length
	$('artifactAbis').textContent = '架构  ' + abis?.join(' / ')
	$('artifactPath').textContent = file.split(/[\\/]/).at(-1)
	$('artifactPath').title = file
	$('artifactReport').hidden = !details.release
	$('artifactReport').textContent =
		'发布前检查 · ' + details.release + '　同目录查看 .report.json'
	$('artifactRisk').hidden = !skipped.length
	$('artifactRisk').textContent = '风险包 · 已跳过 ' + skipped.join('、')
	$('artifact').hidden = false
	$('installApk').hidden = !android
}
function showHint(message, success = false) {
	$('diagnosis').textContent = message
	$('diagnosis').hidden = false
	$('diagnosis').classList.toggle('installed', success)
	log('\n' + message + '\n')
}
$('installApk').onclick = async () => {
	$('config').inert = $('preferences').disabled = $('installApk').disabled = true
	$('installApk').textContent = '安装中…'
	$('diagnosis').hidden = true
	try {
		const device = await api.installApk()
		if (device) showHint('已安装到 ' + device, true)
	} catch (error) {
		const message = error.message.replace(/^.*?Error: /, '').trim()
		const hint = installHint(message)
		if (hint !== message) log(message + '\n')
		showHint('安装失败。' + hint)
	} finally {
		$('config').inert = $('preferences').disabled = $('installApk').disabled = false
		$('installApk').textContent = '安装到真机'
	}
}
$('reveal').onclick = () => api.reveal()
$('openBuild').onclick = () =>
	api.openBuild().then((error) => {
		if (error) log(error + '\n')
	})
$('clearLog').onclick = () => (visibleLog.data = '')
$('copyLog').onclick = async () => {
	await navigator.clipboard.writeText(visibleLog.data)
	$('feedback').textContent = '已复制'
	setTimeout(() => ($('feedback').textContent = ''), 1500)
}
api.onProgress(({ text, step, download, certificate: checked }) => {
	if (text) log(text)
	if (checked !== undefined) showCertificate(checked)
	if (download === null) $('download').hidden = true
	if (download && !$('stop').disabled) {
		const { name, received, total } = download
		const bar = $('downloadProgress')
		const mb = (bytes) => (bytes / 1024 / 1024).toFixed(1)
		$('download').hidden = false
		$('downloadName').textContent = $('downloadName').title = '正在下载 ' + name
		if (total) {
			bar.max = total
			bar.value = received
			$('downloadSize').textContent =
				`${mb(received)} / ${mb(total)} MB · ${Math.floor(bar.position * 100)}%`
		} else {
			bar.removeAttribute('value')
			$('downloadSize').textContent = '已下载 ' + mb(received) + ' MB'
		}
	}
	if (step && !$('stop').disabled) {
		steps.forEach(
			(item, i) => (item.className = i + 1 < step ? 'done' : i + 1 === step ? 'active' : '')
		)
		status(steps[step - 1].textContent + '…', 'working')
	}
})
async function run(action) {
	const pending = profileTask
	await pending
	if (running || pending !== profileTask) return
	if (action !== 'setup') {
		const id = $('platform').value === 'ios' ? bundle : $('packageName')
		if (!id.reportValidity()) return
	}
	running = true
	const setup = action === 'setup'
	const checking = action === 'check'
	const task = setup ? '安装' : checking ? '检查' : '打包'
	const values = config()
	savePreferences()
	if (values.projectType === 'uni-app') {
		values.sdk = state.sdk
		if (!setup) {
			values.allowMissingPlugins = state.allowMissing
			if (!checking) $('allowMissingPlugins').checked = false
			values.appkey = $('appkey').value.trim()
			if (!checking && !$('rememberAppkey').checked) $('appkey').value = ''
		}
	}
	if (!setup && values.platform === 'android' && $('sign').checked) {
		Object.assign(values, {
			sign: true,
			storePassword: $('storePassword').value,
			keyPassword: $('keyPassword').value
		})
		if (!checking && !$('rememberPasswords').checked)
			$('storePassword').value = $('keyPassword').value = ''
	}
	resetResults()
	$('start').disabled = $('fields').disabled = $('preferences').disabled = true
	$('platform').disabled = true
	if (!checking) {
		$('preflight').hidden = true
		$('start').querySelector('span').textContent = setup ? '正在准备环境…' : '正在打包…'
	}
	$('stop').disabled = false
	$('stop').textContent = '取消' + task
	visibleLog.data = ''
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
		if (checking) $('actions').classList.add('checking')
		$('stop').hidden = false
		const result = await api.run(action, values)
		$('openBuild').hidden = !result.buildDir
		$('openBuild').title = result.buildDir || ''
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
			status('已取消' + task)
			log('\n已取消' + task + '。\n')
		} else if (result.ok && checking) {
			status('打包前检查通过', 'success')
		} else if (result.ok) {
			status(
				setup
					? '工具链已就绪'
					: values.debugBase
						? result.skipped.length
							? '调试基座已生成，请核对风险打包日志'
							: '调试基座已生成，校验通过'
						: result.skipped.length
							? '风险包完成，基础校验通过'
							: result.details.release === '阻断'
								? '打包完成，暂不可发布'
								: '打包完成，校验通过',
				'success'
			)
			if (!setup) {
				steps.forEach((item) => (item.className = 'done'))
				$('reveal').hidden = false
				$('reveal').title = result.file
				showArtifact(result)
			}
		} else {
			status(task + '失败，请查看日志', 'failed')
			const hint = diagnose(taskOutput)
			if (hint) showHint(hint)
		}
	} catch (error) {
		log(error.message.replace(/^.*?Error: /, '') + '\n')
		status('请检查配置后重试', 'failed')
	} finally {
		clearInterval(clock)
		taskOutput = ''
		$('stop').hidden = true
		$('actions').classList.remove('checking')
		$('preflight').hidden = false
		tick()
		steps.forEach((item) => item.classList.remove('active'))
		$('fields').disabled = $('preferences').disabled = running = false
		$('platform').disabled = false
		if (setup || (action === 'build' && !$('sign').checked && !certificate)) updateCertificate()
		if (
			setup ||
			state.allowMissing ||
			state.vaporReady === false ||
			state.error ||
			!state.tools
		) {
			const hint = await check()
			if (setup && state.error) log(hint + '\n')
		} else {
			updateStart()
			$('start').disabled = false
		}
	}
}
renderRecentProjects()
await readProject()
