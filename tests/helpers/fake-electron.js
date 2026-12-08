// Fake Electron APIs for main-process tests.
const fs = require('fs');
const os = require('os');
const path = require('path');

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
    emit(name, ...args) { (this.listeners[name] || []).forEach((fn) => fn({}, ...args)); }
    setWindowOpenHandler(fn) { this.openHandler = fn; }
    loadURL(url) { this.url = url; this.loaded.push(['url', url]); return Promise.resolve(); }
    loadFile(file, opts) { this.url = 'file://' + file; this.loaded.push(['file', file, opts]); return Promise.resolve(); }
    getURL() { return this.url; }
    getTitle() { return this.title; }
    isDestroyed() { return this.destroyed; }
    focus() {}
    close() { this.destroyed = true; }
    send(channel, payload) { this.sent.push([channel, payload]); }
    setZoomFactor(f) { this.zoom = f; }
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

  class BrowserWindow {
    constructor(opts) {
      this.opts = opts; this.children = []; this.title = ''; log.windows.push(this);
      this.contentView = {
        addChildView: (v) => { this.children = this.children.filter((c) => c !== v); this.children.push(v); },
        removeChildView: (v) => { this.children = this.children.filter((c) => c !== v); },
      };
    }
    on() {}
    getContentSize() { return [1280, 860]; }
    getNormalBounds() { return { x: 0, y: 0, width: 1280, height: 860 }; }
    isMaximized() { return false; } isMinimized() { return false; } isFullScreen() { return false; }
    isVisible() { return true; } isFocused() { return true; } isDestroyed() { return false; }
    maximize() {} show() {} hide() {} focus() {} restore() {}
    setTitle(t) { this.title = t; }
  }

  const Menu = {
    buildFromTemplate: (t) => t,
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
    screen: { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }] },
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    dialog: { showMessageBox: async (...a) => { log.dialogs.push(a); return { response: 0 }; }, showSaveDialog: async () => ({ canceled: true }) },
    session: {
      fromPartition: (p) => {
        if (!sessions.has(p)) sessions.set(p, { cleared: false, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, clearStorageData() { this.cleared = true; return Promise.resolve(); } });
        return sessions.get(p);
      },
    },
    shell: { openExternal() {} },
    clipboard: { writeText() {} },
  };
  return { electron, log, handlers, sessions, userData };
}

module.exports = { createFakeElectron };
