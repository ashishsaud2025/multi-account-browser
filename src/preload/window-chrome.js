const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chromeApi', {
  get: () => ipcRenderer.invoke('chrome:get'),
  action: (action) => ipcRenderer.invoke('chrome:action', action),
  menu: (id, x, y) => ipcRenderer.invoke('chrome:menu', id, x, y),
  onState: (fn) => ipcRenderer.on('chrome:state', (_event, state) => fn(state)),
});
