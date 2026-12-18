const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('historyApi', {
  get: () => ipcRenderer.invoke('history:get'),
  close: () => ipcRenderer.invoke('history:close'),
  open: (kind, key) => ipcRenderer.invoke('history:open', kind, key),
  remove: (kind, key) => ipcRenderer.invoke('history:remove', kind, key),
  clear: (range) => ipcRenderer.invoke('history:clear', range),
  onShowClear: (fn) => ipcRenderer.on('history:show-clear', () => fn()),
  onState: (fn) => ipcRenderer.on('history:state', (_event, state) => fn(state)),
});
