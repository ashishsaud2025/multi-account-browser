const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  get: () => ipcRenderer.invoke('accounts:get'),
  switch: (id) => ipcRenderer.invoke('accounts:switch', id),
  add: (name, url) => ipcRenderer.invoke('accounts:add', name, url),
  update: (id, patch) => ipcRenderer.invoke('accounts:update', id, patch),
  remove: (id) => ipcRenderer.invoke('accounts:remove', id),
  reorder: (ids) => ipcRenderer.invoke('accounts:reorder', ids),
  toggleSidebar: () => ipcRenderer.invoke('sidebar:toggle'),
  setSidebar: (open, generation) => ipcRenderer.invoke('sidebar:set', open, generation),
  setSidebarStyle: (style) => ipcRenderer.invoke('sidebar:style', style),
  chat: (action) => ipcRenderer.invoke('chat:action', action),
  nav: (action) => ipcRenderer.invoke('nav:action', action),
  go: (text) => ipcRenderer.invoke('nav:go', text),
  tabNew: () => ipcRenderer.invoke('tabs:new'),
  tabSwitch: (id) => ipcRenderer.invoke('tabs:switch', id),
  tabClose: (id) => ipcRenderer.invoke('tabs:close', id),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  onFocusSearch: (cb) => ipcRenderer.on('focus-search', () => cb()),
  onFocusAddress: (cb) => ipcRenderer.on('focus-address', () => cb()),
});
