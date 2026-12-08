const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dlApi', {
  get: () => ipcRenderer.invoke('downloads:get'),
  pause: (id) => ipcRenderer.invoke('downloads:pause', id),
  cancel: (id) => ipcRenderer.invoke('downloads:cancel', id),
  retry: (id) => ipcRenderer.invoke('downloads:retry', id),
  remove: (id) => ipcRenderer.invoke('downloads:remove', id),
  show: (id) => ipcRenderer.invoke('downloads:show', id),
  clear: () => ipcRenderer.invoke('downloads:clear'),
  openFolder: () => ipcRenderer.invoke('downloads:folder'),
  resize: (height) => ipcRenderer.invoke('downloads:resize', height),
  hide: () => ipcRenderer.invoke('downloads:hide'),
  onState: (cb) => ipcRenderer.on('downloads-state', (_e, s) => cb(s)),
});
