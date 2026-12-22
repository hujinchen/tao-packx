const api = window.taoPackX
const $ = (id) => document.getElementById(id)
const defaults = await api.defaults()
const saved = JSON.parse(localStorage.getItem('preferences') || '{}')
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
const steps = [...document.querySelectorAll('li')]
let state,
	running = false
for (const name of names) $(name).value = saved[name] ?? defaults[name] ?? ''
$('platform').value = saved.platform === 'ios' && defaults.mac ? 'ios' : 'android'
$('platform').querySelector('[value="ios"]').disabled = !defaults.mac
if (!defaults.mac) $('platform').querySelector('[value="ios"]').textContent = 'iOS（需 macOS）'
$('online').checked = saved.online ?? true
$('version').textContent = 'Tao PackX ' + defaults.version
let home = $('home').value
let ide = $('ide').value
function updatePlatform() {
	const ios = $('platform').value === 'ios'
	$('iosFields').hidden = $('iosFields').disabled = !ios
	for (const id of ['androidPackage', 'androidSigning']) $(id).hidden = $(id).disabled = ios
	$('revealLabel').textContent = ios ? '查看 IPA' : '查看 APK'
	steps[1].textContent = ios ? '构建并签名 IPA' : '构建 Release APK'
	$('environmentHint').textContent = ios
		? '需安装完整 Xcode 并完成首次启动配置。工具会下载匹配的 iOS Vapor SDK 到工作目录的 .local 下。'
		: '工具链、缓存和测试密钥保存在此目录的 .local 下。复用旧签名时，选择原打包工具根目录。'
	$('reveal').hidden = true
}
$('platform').onchange = async () => {
	updatePlatform()
	localStorage.setItem('preferences', JSON.stringify(config()))
	log((await check()) + '\n')
}
updatePlatform()
function config() {
	const values = Object.fromEntries(names.map((name) => [name, $(name).value.trim()]))
	return { ...values, home, ide, online: $('online').checked }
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
async function check() {
	const ios = $('platform').value === 'ios'
	state = await api.check({ home, ide, platform: $('platform').value })
	const ready = !state.error && state.tools
	$('health').className = ready ? 'ready' : 'missing'
	$('health').textContent = ready ? '环境就绪' : '环境待配置'
	$('start').querySelector('span').textContent = state.error
		? ios
			? '配置 iOS 环境'
			: '配置 HBuilder V'
		: !state.tools
			? '安装工具链'
			: '开始打包'
	$('start').type = ready ? 'submit' : 'button'
	$('builderVersion').textContent = state.error
		? '需要版本 ' + defaults.sdkVersion + '。' + state.error
		: '已匹配版本 ' + defaults.sdkVersion
	$('start').disabled = false
	return (
		state.error ||
		(!state.tools
			? ios
				? '首次使用需下载 iOS Vapor SDK，约 742 MB。'
				: '首次使用需联网安装 JDK、Gradle 和 Android SDK，约 900 MB。'
			: '环境就绪，等待开始打包。')
	)
}
async function readProject(changed) {
	const path = $('project').value.trim()
	const data = await api.project(path)
	if ($('project').value.trim() !== path) return
	$('metadata').textContent = data ? [data.name, data.version].filter(Boolean).join(' · ') : ''
	$('project').setCustomValidity(path && !data ? '请选择包含 manifest.json 的项目目录' : '')
	if (changed) {
		$('packageName').value = data?.packageName || ''
		$('bundle').value = data?.bundle || ''
		$('icon').value = data?.tao ? 'static/image/tao-logo.png' : ''
	}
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
		if (field.id === 'project') await readProject(true)
		if (field.id === 'home') field.oninput()
	}
	picker.append(button)
}
$('preferences').onclick = () => {
	$('home').value = home
	$('ide').value = ide
	$('install').textContent = state.tools ? '检查工具链' : '安装工具链'
	$('environment').showModal()
}
$('home').oninput = () => ($('install').textContent = '安装或检查工具链')
$('cancel').onclick = () => $('environment').close()
async function saveEnvironment() {
	home = $('home').value.trim()
	ide = $('ide').value.trim()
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
	if (state.error || !state.tools) {
		event.preventDefault()
		if (state.error) $('preferences').click()
		else run('setup')
	}
}
$('form').onsubmit = (event) => {
	event.preventDefault()
	run('build')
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
			status(setup ? '工具链已就绪' : '打包完成，校验通过', 'success')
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
log('› ' + (await check()) + '\n')
