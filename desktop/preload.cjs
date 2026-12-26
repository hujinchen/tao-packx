const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('taoPackX', {
	downloadSdk: (target) => ipcRenderer.invoke('sdk-download', target),
	openAppKeyHelp: () => ipcRenderer.invoke('appkey-help'),
	defaults: () => ipcRenderer.invoke('defaults'),
	pick: (kind, current) => ipcRenderer.invoke('pick', kind, current),
	check: (config) => ipcRenderer.invoke('check', config),
	project: (dir) => ipcRenderer.invoke('project', dir),
	profileBundle: (path) => ipcRenderer.invoke('profile-bundle', path),
	androidCertificate: (home, signing, create) =>
		ipcRenderer.invoke('android-certificate', home, signing, create),
	createStore: (home, alias, password) =>
		ipcRenderer.invoke('create-store', home, alias, password),
	installApk: () => ipcRenderer.invoke('install-apk'),
	iconUrl: (dir, icon) => ipcRenderer.invoke('icon-url', dir, icon),
	credentials: (scope, values) => ipcRenderer.invoke('credentials', scope, values),
	plugins: (options) => ipcRenderer.invoke('plugins', options),
	openHx: (options) => ipcRenderer.invoke('open-hx', options),
	reveal: () => ipcRenderer.invoke('reveal'),
	openBuild: () => ipcRenderer.invoke('open-build'),
	run: (action, config) => ipcRenderer.invoke('run', action, config),
	cancelTask: () => ipcRenderer.invoke('cancel-task'),
	cache: (home, id) => ipcRenderer.invoke('cache', home, id),
	onProgress: (callback) => ipcRenderer.on('progress', (_, data) => callback(data))
})
