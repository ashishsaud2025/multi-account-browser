const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('newTabApi', {
  get: () => ipcRenderer.invoke('tabs:prompt-get'),
  submit: (text) => ipcRenderer.invoke('tabs:prompt-submit', text),
  cancel: () => ipcRenderer.invoke('tabs:prompt-cancel'),
});
