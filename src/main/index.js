require('./bootstrap'); // must run first: user-data migration and browser identity

const {
  app, BrowserWindow, WebContentsView, Menu, Tray, nativeImage, nativeTheme,
  ipcMain, dialog, session, shell, clipboard, screen,
} = require('electron');
const path = require('path');
const fs = require('fs');

const {
  APP_NAME, SIDEBAR_VIEW_W, HANDLE_COL_W, PILL_BOX_H, SLIDE_MS, DEFAULT_SETTINGS,
  asset, renderer, preload,
} = require('./config');
const { newId, label, firstGrapheme } = require('./util');
const { toHttpUrl } = require('./urls');
const { loadData, saveData } = require('./store');
const { adapterFor } = require('../adapters');
const { createPermissions } = require('./permissions');
const { readFullChat, asText, asMarkdown, lastReply, safeName } = require('./chat');
const { buildAppMenuTemplate, buildTrayTemplate } = require('./menu');

let win, sidebar, toastView, tray;
let accounts = [];
let activeId = null;
let settings = { ...DEFAULT_SETTINGS };
const views = new Map(); // account id -> WebContentsView
let sidebarShown = true; // true while the sidebar view is full size (open, or sliding shut)
let closeTimer = null;
let saveTimer = null;
let toastTimer = null;
let pushTimer = null;
let quitting = false;

const partitionOf = (id) => `persist:acc-${id}`;
const dataFile = () => path.join(app.getPath('userData'), 'accounts.json');
const accountById = (id) => accounts.find((a) => a.id === id);

const setupSession = createPermissions({
  partitionOf,
  getWindow: () => win,
  getAccountName: (id) => accountById(id)?.name,
});

const load = (wc, url) => wc.loadURL(url).catch(() => { /* failures show the retry page */ });

function loadHome(wc, acc) {
  if (acc && acc.url) load(wc, acc.url);
  else wc.loadFile(renderer('start', 'index.html'), { query: { name: acc ? acc.name : '' } });
}

function currentUrl() {
  const wc = views.get(activeId)?.webContents;
  if (!wc || wc.isDestroyed()) return '';
  const u = wc.getURL();
  return u.startsWith('file:') ? '' : u;
}

function loadAll() {
  const d = loadData(dataFile());
  accounts = d.accounts;
  activeId = d.activeId;
  settings = d.settings;
}

function save() {
  saveData(dataFile(), { accounts, activeId, settings });
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { save(); } catch { /* ignore */ } }, 400);
}

// kind: 'ok' (default), 'info' or 'warn'
function toast(msg, kind = 'ok') {
  if (!win || win.isDestroyed() || !toastView) return;
  const [w, h] = win.getContentSize();
  const tw = 520;
  const th = 64;
  toastView.setBounds({ x: Math.round((w - tw) / 2), y: h - th - 16, width: tw, height: th });
  toastView.webContents.executeJavaScript(`show(${JSON.stringify(msg)}, ${JSON.stringify(kind)})`).catch(() => {});
  win.contentView.addChildView(toastView); // top of the stack
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 2800);
}

function hideToast() {
  clearTimeout(toastTimer);
  try { win.contentView.removeChildView(toastView); } catch { /* already gone */ }
}

function getView(id) {
  if (views.has(id)) return views.get(id);
  setupSession(id);

  const view = new WebContentsView({
    webPreferences: { partition: partitionOf(id) }, // isolated cookies + storage
  });
  const wc = view.webContents;

  // Links: new tabs open in this same view; real popups (login windows) stay in this account's session
  wc.setWindowOpenHandler(({ url, disposition }) => {
    let proto = '';
    try { proto = new URL(url).protocol; } catch { /* ignore */ }
    if (proto === 'mailto:' || proto === 'tel:') {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    if (proto !== 'http:' && proto !== 'https:') return { action: 'deny' };
    if (disposition === 'new-window') {
      return { action: 'allow', overrideBrowserWindowOptions: { parent: win, width: 520, height: 700, autoHideMenuBar: true } };
    }
    load(wc, url);
    return { action: 'deny' };
  });

  // Clicking into the page tucks the sidebar away
  wc.on('focus', () => {
    if (settings.sidebarOpen) setSidebarOpen(false);
  });

  // Per-account zoom
  wc.on('did-finish-load', () => {
    const acc = accountById(id);
    if (acc) wc.setZoomFactor(acc.zoom || 1);
  });

  // Keep address bar, title and chat tools in step with the page
  const onNav = () => {
    if (id !== activeId) return;
    updateTitle();
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushState, 100);
  };
  wc.on('did-navigate', onNav);
  wc.on('did-navigate-in-page', onNav);
  wc.on('page-title-updated', () => { if (id === activeId) updateTitle(); });

  // Offline / failed load: show a retry page instead of a blank view
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || String(url).startsWith('file:')) return;
    wc.loadFile(renderer('error', 'index.html'), { query: { url, desc, code: String(code) } });
  });

  loadHome(wc, accountById(id));
  win.contentView.addChildView(view);
  win.contentView.addChildView(sidebar); // re-adding moves it to the top, so it overlays the page
  views.set(id, view);
  return view;
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  if (sidebarShown) {
    sidebar.setBounds({ x: 0, y: 0, width: SIDEBAR_VIEW_W, height: h });
  } else {
    const y = Math.max(0, Math.round((h - PILL_BOX_H) / 2));
    sidebar.setBounds({ x: 0, y, width: HANDLE_COL_W, height: Math.min(PILL_BOX_H, h) });
  }
  const v = views.get(activeId);
  if (v) v.setBounds({ x: 0, y: 0, width: w, height: h }); // the sidebar floats over the page
}

function updateTitle() {
  const a = accountById(activeId);
  if (!a || !win || win.isDestroyed()) return;
  const wc = views.get(activeId)?.webContents;
  const t = wc && !wc.isDestroyed() ? wc.getTitle() : '';
  win.setTitle(t ? `${label(a)} – ${t}` : label(a));
}

function showActive(focusPage = true) {
  const view = getView(activeId);
  views.forEach((v) => v.setVisible(v === view));
  updateTitle();
  layout();
  if (focusPage) view.webContents.focus();
}

// The slide itself is a CSS transition inside the sidebar page. Here we only switch the view between
// full size (open) and pill-only (collapsed), after the slide has finished.
function setSidebarOpen(open, { focus = true } = {}) {
  settings.sidebarOpen = open;
  saveSoon();
  clearTimeout(closeTimer);

  if (open) {
    sidebarShown = true;
    layout();
    pushState();
    if (focus) sidebar.webContents.focus();
  } else {
    pushState(); // the page starts sliding out
    closeTimer = setTimeout(() => {
      sidebarShown = false;
      layout();
    }, SLIDE_MS);
  }
}

function findAccount() {
  setSidebarOpen(true);
  sidebar.webContents.send('focus-search');
}

function focusAddress() {
  setSidebarOpen(true);
  sidebar.webContents.send('focus-address');
}

function stateForSidebar() {
  const url = currentUrl();
  return {
    accounts,
    activeId,
    open: settings.sidebarOpen,
    hoverOpen: settings.hoverOpen,
    url,
    tools: Boolean(adapterFor(url)),
  };
}

function pushState() {
  if (sidebar && !sidebar.webContents.isDestroyed()) {
    sidebar.webContents.send('state', stateForSidebar());
  }
  buildMenu();
  rebuildTray();
}

function switchTo(id) {
  if (!accountById(id)) return;
  activeId = id;
  save();
  showActive();
  pushState();
}

function addAccount(name, url) {
  const raw = String(url || '').trim();
  const home = raw ? toHttpUrl(raw, { allowSearch: false }) : '';
  if (raw && !home) {
    toast('That website address does not look valid', 'warn');
    return false;
  }
  const clean = String(name || '').trim().slice(0, 40) || `Account ${accounts.length + 1}`;
  const acc = { id: newId(), name: clean, url: home, color: '', emoji: '', zoom: 1 };
  accounts.push(acc);
  switchTo(acc.id);
  return true;
}

function updateAccount(id, patch = {}) {
  const acc = accountById(id);
  if (!acc || typeof patch !== 'object' || !patch) return;
  if (typeof patch.name === 'string') {
    const n = patch.name.trim().slice(0, 40);
    if (n) acc.name = n;
  }
  if (typeof patch.color === 'string') {
    acc.color = /^#[0-9a-f]{6}$/i.test(patch.color) ? patch.color : '';
  }
  if (typeof patch.emoji === 'string') acc.emoji = firstGrapheme(patch.emoji);
  if (typeof patch.url === 'string') {
    const t = patch.url.trim();
    if (!t) {
      acc.url = '';
    } else {
      const u = toHttpUrl(t, { allowSearch: false });
      if (u) acc.url = u;
      else toast('That start page address does not look valid, so the old one was kept', 'warn');
    }
  }
  save();
  if (id === activeId) updateTitle();
  pushState();
}

function reorderAccounts(ids) {
  if (!Array.isArray(ids) || ids.length !== accounts.length) return;
  const map = new Map(accounts.map((a) => [a.id, a]));
  if (new Set(ids).size !== ids.length || !ids.every((id) => map.has(id))) return;
  accounts = ids.map((id) => map.get(id));
  save();
  pushState();
}

async function removeAccount(id) {
  if (accounts.length <= 1) return;
  const acc = accountById(id);
  if (!acc) return;

  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['Remove', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    title: 'Remove account',
    message: `Remove "${acc.name}"?`,
    detail: 'You will be signed out and its saved login data will be deleted from this app. Your accounts on the websites themselves are not affected.',
  });
  if (response !== 0) return;

  const view = views.get(id);
  if (view) {
    win.contentView.removeChildView(view);
    view.webContents.close();
    views.delete(id);
  }
  try {
    await session.fromPartition(partitionOf(id)).clearStorageData();
  } catch { /* ignore */ }

  accounts = accounts.filter((a) => a.id !== id);
  if (activeId === id) activeId = accounts[0].id;
  save();
  showActive();
  pushState();
}

function navigate(action) {
  const wc = views.get(activeId)?.webContents;
  if (!wc) return;
  const nh = wc.navigationHistory;
  if (action === 'back' && nh.canGoBack()) nh.goBack();
  else if (action === 'forward' && nh.canGoForward()) nh.goForward();
  else if (action === 'reload') {
    if (wc.getURL().startsWith('file:')) loadHome(wc, accountById(activeId)); // leaving the start or error page
    else wc.reload();
  } else if (action === 'home') {
    loadHome(wc, accountById(activeId));
    wc.focus();
  } else if (action === 'new') {
    const adapter = adapterFor(wc.getURL());
    if (adapter) {
      load(wc, adapter.newChatUrl);
      wc.focus();
    }
  }
}

function goTo(text) {
  const wc = views.get(activeId)?.webContents;
  if (!wc) return;
  const url = toHttpUrl(text, { allowSearch: true });
  if (!url) {
    toast('Enter a web address or a search term', 'warn');
    return;
  }
  load(wc, url);
  wc.focus();
}

function setZoom(factor) {
  const acc = accountById(activeId);
  const view = views.get(activeId);
  if (!acc || !view) return;
  acc.zoom = Math.min(3, Math.max(0.5, Math.round(factor * 100) / 100));
  view.webContents.setZoomFactor(acc.zoom);
  saveSoon();
  toast(`Zoom ${Math.round(acc.zoom * 100)}%`, 'info');
}

let readingChat = false;

async function chatAction(action) {
  if (readingChat) return toast('Still reading the chat…', 'info');
  readingChat = true;
  try {
    return await runChatAction(action);
  } finally {
    readingChat = false;
  }
}

async function runChatAction(action) {
  const adapter = adapterFor(currentUrl());
  if (!adapter) return toast('Chat tools only work on supported chat sites', 'warn');

  const wc = views.get(activeId)?.webContents;
  const chat = await readFullChat(wc, adapter, { onStart: () => toast('Reading the full chat…', 'info') });
  if (!chat || (!chat.messages.length && !chat.fallbackText)) {
    return toast('Nothing to copy. Open a chat first.', 'warn');
  }
  const msgs = chat.messages;
  const missing = msgs.length && !msgs.some((m) => m.role === 'assistant')
    ? ' (replies were not found: use Chat > Copy chat diagnostics)'
    : '';

  switch (action) {
    case 'debug':
      clipboard.writeText(JSON.stringify(chat.debug, null, 2));
      return toast('Copied diagnostics. Paste them to your assistant.');

    case 'copy-text':
      if (!msgs.length) {
        clipboard.writeText(chat.fallbackText);
        return toast('Copied page text (chat layout not recognised)', 'info');
      }
      clipboard.writeText(asText(msgs));
      return toast(`Copied ${msgs.length} messages${missing}`, missing ? 'warn' : 'ok');

    case 'copy-md':
      clipboard.writeText(asMarkdown(chat));
      return toast(
        msgs.length ? `Copied ${msgs.length} messages as Markdown${missing}` : 'Copied page text (chat layout not recognised)',
        msgs.length && !missing ? 'ok' : 'warn',
      );

    case 'copy-last': {
      const last = lastReply(msgs);
      if (!last) return toast('No reply found', 'warn');
      clipboard.writeText(last.md);
      return toast('Copied last reply');
    }

    case 'save-md': {
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        defaultPath: `${safeName(chat.title)}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (canceled || !filePath) return undefined;
      try {
        fs.writeFileSync(filePath, asMarkdown(chat), 'utf8');
        return toast(`Saved ${path.basename(filePath)}`);
      } catch {
        return toast('Could not save the file', 'warn');
      }
    }
    default:
      return undefined;
  }
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function boundsVisible(b) {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + b.height > a.y;
  });
}

function quitApp() {
  quitting = true;
  app.quit();
}

function createTray() {
  const icon = nativeImage.createFromPath(asset('icons', 'tray.png'));
  if (icon.isEmpty()) return;
  tray = new Tray(icon);
  tray.setToolTip(APP_NAME);
  tray.on('click', () => (win.isVisible() && win.isFocused() ? win.hide() : showWindow()));
  rebuildTray();
}

function rebuildTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate(buildTrayTemplate(menuContext())));
}

// Build menus from current state and action callbacks.
const menuActions = {
  switchTo,
  findAccount,
  focusAddress,
  navigate,
  chat: chatAction,
  toggleSidebar: () => setSidebarOpen(!settings.sidebarOpen),
  setZoom,
  openDevTools: () => views.get(activeId)?.webContents.openDevTools({ mode: 'detach' }),
  setHoverOpen: (value) => { settings.hoverOpen = value; save(); pushState(); },
  setCloseToTray: (value) => { settings.closeToTray = value; save(); },
  showWindow,
  quit: quitApp,
};

function menuContext() {
  return {
    accounts,
    activeId,
    settings,
    hasTools: Boolean(adapterFor(currentUrl())),
    zoom: accountById(activeId)?.zoom || 1,
    actions: menuActions,
  };
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenuTemplate(menuContext())));
}

ipcMain.handle('accounts:get', () => stateForSidebar());
ipcMain.handle('accounts:switch', (_e, id) => switchTo(id));
ipcMain.handle('accounts:add', (_e, name, url) => addAccount(name, url));
ipcMain.handle('accounts:update', (_e, id, patch) => updateAccount(id, patch));
ipcMain.handle('accounts:remove', (_e, id) => removeAccount(id));
ipcMain.handle('accounts:reorder', (_e, ids) => reorderAccounts(ids));
ipcMain.handle('sidebar:toggle', () => setSidebarOpen(!settings.sidebarOpen));
ipcMain.handle('sidebar:set', (_e, open) => setSidebarOpen(Boolean(open), { focus: false }));
ipcMain.handle('chat:action', (_e, action) => chatAction(action));
ipcMain.handle('nav:action', (_e, action) => navigate(action));
ipcMain.handle('nav:go', (_e, text) => goTo(text));
ipcMain.handle('toast:dismiss', () => hideToast());

function createWindow() {
  const b = settings.bounds;
  const useSaved = b && boundsVisible(b);

  win = new BrowserWindow({
    ...(useSaved
      ? { x: b.x, y: b.y, width: b.width, height: b.height }
      : { width: 1280, height: 860 }),
    minWidth: 700,
    minHeight: 500,
    title: APP_NAME,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b2130' : '#eef1f7',
    icon: asset('icons', 'icon.png'),
  });
  if (settings.maximized) win.maximize();

  sidebarShown = settings.sidebarOpen;

  sidebar = new WebContentsView({
    webPreferences: {
      preload: preload('sidebar.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  sidebar.setBackgroundColor('#00000000'); // transparent: only the card and the pill are visible
  win.contentView.addChildView(sidebar);
  sidebar.webContents.loadFile(renderer('sidebar', 'index.html'));

  toastView = new WebContentsView({
    webPreferences: {
      preload: preload('toast.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  toastView.setBackgroundColor('#00000000');
  toastView.webContents.loadFile(renderer('toast', 'index.html'));

  const trackBounds = () => {
    if (!win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) {
      settings.bounds = win.getNormalBounds();
    }
    settings.maximized = win.isMaximized();
    saveSoon();
  };
  win.on('resize', () => { layout(); trackBounds(); });
  win.on('move', trackBounds);
  win.on('maximize', trackBounds);
  win.on('unmaximize', trackBounds);

  win.on('close', (e) => {
    if (!quitting && settings.closeToTray && tray) {
      e.preventDefault();
      win.hide();
      if (process.platform === 'win32' && !settings.trayHintShown) {
        settings.trayHintShown = true;
        save();
        tray.displayBalloon({
          title: `${APP_NAME} is still running`,
          content: 'Use the tray icon to reopen it or quit.',
        });
      }
    }
  });

  showActive(!settings.sidebarOpen); // sidebar open on start: don't steal focus
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.on('before-quit', () => {
    quitting = true;
    try { save(); } catch { /* ignore */ }
  });
  app.on('window-all-closed', () => app.quit());

  app.whenReady().then(() => {
    loadAll();
    createWindow();
    createTray();
    buildMenu();
  });
}
