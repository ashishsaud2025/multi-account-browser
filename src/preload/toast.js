const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('toastApi', {
  dismiss: () => ipcRenderer.invoke('toast:dismiss'),
});
