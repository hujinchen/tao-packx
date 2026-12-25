const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('taoPackX', {
	downloadSdk: (target) => ipcRenderer.invoke('sdk-download', target),
	openAppKeyHelp: () => ipcRenderer.invoke('appkey-help'),
	defaults: () => ipcRenderer.invoke('defaults'),
	pick: (kind, current) => ipcRenderer.invoke('pick', kind, current),
	check: (config) => ipcRenderer.invoke('check', config),
	project: (dir) => ipcRenderer.invoke('project', dir),
	iconUrl: (dir, icon) => ipcRenderer.invoke('icon-url', dir, icon),
	credentials: (scope, values) => ipcRenderer.invoke('credentials', scope, values),
	plugins: (options) => ipcRenderer.invoke('plugins', options),
	openHx: (options) => ipcRenderer.invoke('open-hx', options),
	reveal: () => ipcRenderer.invoke('reveal'),
	run: (action, config) => ipcRenderer.invoke('run', action, config),
	onProgress: (callback) => ipcRenderer.on('progress', (_, data) => callback(data))
})
