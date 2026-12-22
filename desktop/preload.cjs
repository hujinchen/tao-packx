const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('taoPackX', {
	defaults: () => ipcRenderer.invoke('defaults'),
	pick: (kind, current) => ipcRenderer.invoke('pick', kind, current),
	check: (config) => ipcRenderer.invoke('check', config),
	project: (dir) => ipcRenderer.invoke('project', dir),
	reveal: () => ipcRenderer.invoke('reveal'),
	run: (action, config) => ipcRenderer.invoke('run', action, config),
	onProgress: (callback) => ipcRenderer.on('progress', (_, data) => callback(data))
})
