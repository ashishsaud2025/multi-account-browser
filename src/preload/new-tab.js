const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('newTabApi', {
  submit: (text) => ipcRenderer.invoke('tabs:prompt-submit', text),
  cancel: () => ipcRenderer.invoke('tabs:prompt-cancel'),
});
