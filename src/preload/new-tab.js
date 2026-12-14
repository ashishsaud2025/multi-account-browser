const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('newTabApi', {
  get: () => ipcRenderer.invoke('tabs:prompt-get'),
  submit: (text) => ipcRenderer.invoke('tabs:prompt-submit', text),
  search: (text) => ipcRenderer.invoke('tabs:prompt-search', text),
  runAction: (action, payload) => ipcRenderer.invoke('tabs:prompt-action', action, payload),
  history: (text) => ipcRenderer.invoke('tabs:prompt-history', text),
  cancel: () => ipcRenderer.invoke('tabs:prompt-cancel'),
});
