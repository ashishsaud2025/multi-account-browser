// Fake Electron APIs for main-process tests.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('node:events');

function createFakeElectron() {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-appdata-'));
  const userData = path.join(appData, 'multi-account-browser');
  fs.mkdirSync(userData, { recursive: true });

  const log = { views: [], windows: [], menus: [], trayMenus: [], dialogs: [] };
  const handlers = {};

  class FakeWebContents {
    constructor() { this.url = ''; this.title = ''; this.zoom = 1; this.loaded = []; this.sent = []; this.scripts = []; this.listeners = {}; this.destroyed = false; }
    on(name, fn) { (this.listeners[name] ||= []).push(fn); }
    // Emit simulated navigation and loading events.
    emit(name, ...args) {
      let prevented = false;
      (this.listeners[name] || []).forEach((fn) => fn({ preventDefault: () => { prevented = true; } }, ...args));
      return prevented;
    }
    setWindowOpenHandler(fn) { this.openHandler = fn; }
    loadURL(url) { this.url = url; this.loaded.push(['url', url]); return Promise.resolve(); }
    loadFile(file, opts) { this.url = 'file://' + file; this.loaded.push(['file', file, opts]); return Promise.resolve(); }
    getURL() { return this.url; }
    getTitle() { return this.title; }
    isDestroyed() { return this.destroyed; }
    focus() { log.focused = this; }
    isFocused() { return log.focused === this; }
    close() { this.destroyed = true; }
    send(channel, payload) { this.sent.push([channel, payload]); }
    setZoomFactor(f) { this.zoom = f; }
    downloadURL(url) { (this.downloaded ||= []).push(url); }
    reload() {}
    openDevTools() {}
    executeJavaScript(code) { this.scripts.push(code); return Promise.resolve(undefined); }
    get navigationHistory() { return { canGoBack: () => false, canGoForward: () => false, goBack() {}, goForward() {} }; }
  }

  class WebContentsView {
    constructor(opts) { this.opts = opts; this.webContents = new FakeWebContents(); this.bounds = null; this.visible = true; log.views.push(this); }
    setBounds(b) { this.bounds = b; }
    setVisible(v) { this.visible = v; }
    setBackgroundColor(c) { this.background = c; }
  }

  class BrowserWindow extends EventEmitter {
    constructor(opts) {
      super();
      this.opts = opts; this.children = []; this.title = ''; this.webContents = new FakeWebContents(); log.windows.push(this);
      this.contentView = {
        addChildView: (v) => { this.children = this.children.filter((c) => c !== v); this.children.push(v); },
        removeChildView: (v) => { this.children = this.children.filter((c) => c !== v); },
      };
    }
    close() {
      let prevented = false;
      this.emit('close', { preventDefault: () => { prevented = true; } });
      if (!prevented) { this.webContents.close(); this.emit('closed'); }
    }
    removeMenu() {}
    loadFile(file) { return this.webContents.loadFile(file); }
    getContentSize() { return [1280, 860]; }
    getContentBounds() { const [width, height] = this.getContentSize(); return { x: 0, y: 0, width, height }; }
    getNormalBounds() { return { x: 0, y: 0, width: 1280, height: 860 }; }
    isMaximized() { return Boolean(this.maximized); } isMinimized() { return Boolean(this.minimized); } isFullScreen() { return false; }
    isVisible() { return !this.hidden; } isFocused() { return !this.blurred; } isDestroyed() { return this.webContents.isDestroyed(); }
    maximize() { this.maximized = true; this.emit('maximize'); }
    unmaximize() { this.maximized = false; this.emit('unmaximize'); }
    minimize() { this.minimized = true; this.emit('minimize'); }
    show() { this.hidden = false; this.emit('show'); }
    hide() { this.hidden = true; this.emit('hide'); }
    focus() {} restore() { this.minimized = false; this.emit('restore'); }
    setTitle(t) { this.title = t; } getTitle() { return this.title; }
  }

  const Menu = {
    buildFromTemplate: (t) => {
      const menu = [...t];
      Object.defineProperties(menu, {
        popup: { value: (options) => { log.popup = { menu, options }; } },
        closePopup: { value: () => { if (log.popup?.menu === menu) log.popup.options.callback(); } },
      });
      return menu;
    },
    setApplicationMenu: (t) => log.menus.push(t),
  };
  class Tray {
    constructor() { log.tray = this; }
    setToolTip() {} on() {} displayBalloon() {}
    setContextMenu(t) { log.trayMenus.push(t); }
  }

  const sessions = new Map();
  const electron = {
    app: {
      getPath: (name) => (name === 'userData' ? userData : appData),
      setPath() {}, getName: () => 'multi-account-browser', userAgentFallback: 'Mozilla/5.0 Chrome/130 Electron/33 multi-account-browser/2.2.0 Safari/537.36',
      requestSingleInstanceLock: () => true, on() {}, quit() {}, whenReady: () => Promise.resolve(),
    },
    BrowserWindow, WebContentsView, Menu, Tray,
    nativeImage: { createFromPath: () => ({ isEmpty: () => false }) },
    nativeTheme: { shouldUseDarkColors: false },
    screen: { getCursorScreenPoint: () => ({ x: 640, y: 400 }), getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }] },
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    dialog: {
      showMessageBox: async (...a) => { log.dialogs.push(a); return { response: 0 }; },
      showSaveDialog: async () => ({ canceled: true }),
      showOpenDialog: async () => (log.nextFolder ? { canceled: false, filePaths: [log.nextFolder] } : { canceled: true, filePaths: [] }),
    },
    session: {
      fromPartition: (p) => {
        if (!sessions.has(p)) {
          sessions.set(p, {
            cleared: false, listeners: {}, downloaded: [],
            setPermissionRequestHandler() {}, setPermissionCheckHandler() {},
            clearStorageData() { this.cleared = true; return Promise.resolve(); },
            on(name, fn) { (this.listeners[name] ||= []).push(fn); },
            downloadURL(url) { this.downloaded.push(url); },
            webRequest: { onBeforeRequest(_filter, listener) { this.beforeRequest = listener; } },
          });
        }
        return sessions.get(p);
      },
    },
    shell: {
      openExternal() {},
      showItemInFolder: (p) => (log.shown ||= []).push(p),
      openPath: async (p) => { (log.opened ||= []).push(p); return ''; },
    },
    clipboard: { writeText() {} },
  };
  return { electron, log, handlers, sessions, userData };
}

// DownloadItem test double with controllable progress and completion.
class FakeDownloadItem {
  constructor({ filename = 'file.bin', url = 'https://example.com/file.bin', total = 1000 } = {}) {
    this.filename = filename; this.url = url; this.total = total; this.received = 0;
    this.savePath = ''; this.paused = false; this.resumable = true; this.listeners = {};
  }
  on(name, fn) { (this.listeners[name] ||= []).push(fn); }
  once(name, fn) { this.on(name, fn); }
  emit(name, ...a) { (this.listeners[name] || []).forEach((fn) => fn({}, ...a)); }
  getFilename() { return this.filename; } getURL() { return this.url; }
  getTotalBytes() { return this.total; } getReceivedBytes() { return this.received; }
  setSavePath(p) { this.savePath = p; } getSavePath() { return this.savePath; }
  isPaused() { return this.paused; } canResume() { return this.resumable; }
  pause() { this.paused = true; } resume() { this.paused = false; }
  cancel() { this.cancelled = true; this.emit('done', 'cancelled'); }
  progress(received, state = 'progressing') { this.received = received; this.emit('updated', state); }
  finish(state = 'completed') { if (state === 'completed') this.received = this.total; this.emit('done', state); }
}

module.exports = { createFakeElectron, FakeDownloadItem };
