const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tabsApi', {
  get: () => ipcRenderer.invoke('tabs:get'),
  switch: (id) => ipcRenderer.invoke('tabs:switch', id),
  new: () => ipcRenderer.invoke('tabs:new'),
  close: (id) => ipcRenderer.invoke('tabs:close', id),
  toggleSidebar: () => ipcRenderer.invoke('sidebar:toggle'),
  getDownloads: () => ipcRenderer.invoke('downloads:get'),
  toggleDownloads: () => ipcRenderer.invoke('downloads:toggle'),
  toggleHistory: () => ipcRenderer.invoke('history:toggle'),
  onDownloads: (cb) => ipcRenderer.on('downloads-state', (_e, s) => cb(s)),
  onState: (cb) => ipcRenderer.on('tabs-state', (_e, s) => cb(s)),
});
