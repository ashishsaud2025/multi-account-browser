require('./bootstrap'); // must run first: user-data migration and browser identity

const {
  app, BrowserWindow, WebContentsView, Menu, Tray, nativeImage, nativeTheme,
  ipcMain, dialog, session, shell, clipboard, screen, systemPreferences,
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const {
  APP_NAME, SIDEBAR_VIEW_W, HANDLE_COL_W, PILL_BOX_H, SLIDE_MS, TABBAR_H, MAX_TABS, DL_VIEW_W, DL_VIEW_H, DEFAULT_SETTINGS,
  asset, renderer, preload,
} = require('./config');
const { newId, label, firstGrapheme, badgeColor } = require('./util');
const { makeTab, tabById, activeTabOf, addTab, planClose, cycle, tabLabel, isHttp } = require('./tabs');
const { toHttpUrl } = require('./urls');
const { loadData, saveData } = require('./store');
const { adapterFor } = require('../adapters');
const { createPermissions } = require('./permissions');
const { readFullChat, asText, asMarkdown, lastReply, safeName } = require('./chat');
const { buildAppMenuTemplate, buildTrayTemplate } = require('./menu');
const { createDownloads } = require('./downloads');
const { createAdBlocker } = require('./adblock');
const { createRecentUrls } = require('./recent-urls');
const { createPastSearches } = require('./past-searches');
const { createGoogleSuggestions } = require('./google-suggestions');
const { CHROME_HEIGHT, dispatchShortcut } = require('./window-chrome');
const { createHoverEdge, slidePosition, isLeftHot } = require('./immersive');

const customFrame = process.platform === 'win32';
const titleHeight = customFrame ? CHROME_HEIGHT : 0;
const topHeight = titleHeight + TABBAR_H;
const topEdge = createHoverEdge('top', topHeight);
const leftEdge = createHoverEdge('left', SIDEBAR_VIEW_W);

let win, sidebar, tabbar, toastView, downloadsView, tray;
let chromeView, chromePopup;
let lastFocusedContents;
let appMenuTemplate = [];
let immersive = customFrame;
let immersiveTimer;
let edgeTrackingInterval;
let topOffset = immersive ? -topHeight : 0;
let topMotion;
let topRevealed = false;
let immersiveSidebarOpen = false;
let sidebarTransientOpen = false;
let sidebarHoverGeneration = 0;
let blockLeftUntilExit = false;
let tabPrompt;
let historyPanel;
let recentUrls, pastSearches;
let downloads;               // the download manager, created once the app is ready
let downloadsOpen = false;   // is the downloads list showing?
let downloadsBlurAt = 0;     // when it last closed because it lost focus (see toggleDownloads)
const sessionsHooked = new Set();
let accounts = [];
let activeId = null;
let settings = { ...DEFAULT_SETTINGS };
const googleSuggestions = createGoogleSuggestions({ enabled: () => settings.googleSuggestions === true });
const attachAdBlocker = createAdBlocker({
  filterFile: asset('adblock', 'easylist.txt'),
  enabled: () => settings.blockAds !== false,
});
const tabViews = new Map(); // tab id -> WebContentsView (created the first time a tab is shown)
const loadingTabs = new Set(); // tab ids whose page is loading right now (not saved)
let sidebarShown = true; // true while the sidebar view is full size (open, or sliding shut)
let closeTimer = null;
let saveTimer = null;
let toastTimer = null;
let pushTimer = null;
let quitting = false;

const partitionOf = (id) => `persist:acc-${id}`;
const dataFile = () => path.join(app.getPath('userData'), 'accounts.json');
const accountById = (id) => accounts.find((a) => a.id === id);
const manualSidebarOpen = () => immersive ? immersiveSidebarOpen : settings.sidebarOpen;
const sidebarOpen = () => manualSidebarOpen() || sidebarTransientOpen;
const edgeSidebar = () => settings.sidebarStyle === 'edge';
const activeBrowserWindow = () => !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused();
const reducedMotion = () => Boolean(systemPreferences?.getAnimationSettings()?.prefersReducedMotion);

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

const isStartPage = (u) => u.startsWith('file:') && u.includes('/renderer/start/');

const activeAccount = () => accountById(activeId);
const activeTab = () => { const a = activeAccount(); return a ? activeTabOf(a) : null; };
const accountOfTab = (tabId) => accounts.find((a) => a.tabs.some((t) => t.id === tabId));
const liveWc = (tabId) => {
  const wc = tabViews.get(tabId)?.webContents;
  return wc && !wc.isDestroyed() ? wc : null;
};
const activeWc = () => { const t = activeTab(); return t ? liveWc(t.id) : null; };

function currentUrl() {
  const wc = activeWc();
  if (!wc) return '';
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
  if (tabPrompt) win.contentView.addChildView(tabPrompt.view);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 2800);
}

function hideToast() {
  clearTimeout(toastTimer);
  try { win.contentView.removeChildView(toastView); } catch { /* already gone */ }
}

// Create tab views on first use. Tabs in the same account share a session.

// Overlays that must stay above the page views. Re-adding a view moves it to the top.
function raiseOverlays() {
  if (historyPanel) win.contentView.addChildView(historyPanel.view);
  win.contentView.addChildView(tabbar);
  win.contentView.addChildView(sidebar);
  if (immersive) win.contentView.addChildView(tabbar);
  if (chromeView) win.contentView.addChildView(chromeView);
  if (downloadsOpen) win.contentView.addChildView(downloadsView);
  if (tabPrompt) win.contentView.addChildView(tabPrompt.view);
}

function makeView(options) {
  const view = new WebContentsView(options);
  if (customFrame) {
    const wc = view.webContents;
    wc.on('before-input-event', (event, input) => dispatchShortcut(event, input, appMenuTemplate));
    wc.on('focus', () => { lastFocusedContents = wc; });
  }
  return view;
}

// Keeps a tab's saved address and title in step with what its page shows.
// The start page is saved as '' and the error page keeps the address that failed.
function syncTab(tab, wc) {
  if (wc.isDestroyed()) return;
  const u = wc.getURL();
  if (u.startsWith('file:')) {
    if (isStartPage(u)) tab.url = '';
    tab.title = '';
  } else if (isHttp(u)) {
    tab.url = u;
    tab.title = String(wc.getTitle() || '').slice(0, 200);
  }
}

function ensureTabView(acc, tab) {
  if (tabViews.has(tab.id)) return tabViews.get(tab.id);
  setupSession(acc.id);
  if (!sessionsHooked.has(acc.id)) {
    const accountSession = session.fromPartition(partitionOf(acc.id));
    downloads.attach(accountSession, acc.id);
    attachAdBlocker(accountSession);
    sessionsHooked.add(acc.id);
  }

  const view = makeView({
    webPreferences: { partition: partitionOf(acc.id) }, // isolated cookies + storage
  });
  const wc = view.webContents;
  tabViews.set(tab.id, view);
  const isActive = () => activeTab()?.id === tab.id;
  let recordablePage = false;

  // Links: popups (login windows) stay in this account's session; everything else opens a tab
  wc.setWindowOpenHandler(({ url, disposition }) => {
    let proto = '';
    try { proto = new URL(url).protocol; } catch { /* ignore */ }
    if (proto === 'mailto:' || proto === 'tel:') {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    if (proto === 'blob:') {
      // a file the page built itself, opened in a new tab: download it instead
      wc.downloadURL(url);
      return { action: 'deny' };
    }
    if (proto !== 'http:' && proto !== 'https:') return { action: 'deny' };
    if (disposition === 'new-window') {
      return { action: 'allow', overrideBrowserWindowOptions: { parent: win, width: 520, height: 700, autoHideMenuBar: true } };
    }
    openTab(acc.id, url, { activate: disposition !== 'background-tab', after: tab.id });
    return { action: 'deny' };
  });

  wc.on('context-menu', (_event, { linkURL, isEditable, selectionText, editFlags, menuSourceType }) => {
    const pageURL = wc.getURL();
    const isCurrentPage = () => isActive() && !historyPanel && !tabPrompt &&
      !win.isDestroyed() && !wc.isDestroyed() && wc.getURL() === pageURL;
    if (!isHttp(pageURL) || !isCurrentPage()) return;

    const items = [];
    const add = (label, action, enabled = true) => {
      items.push({ label, enabled, click: () => { if (isCurrentPage()) action(); } });
    };

    if (isHttp(linkURL)) {
      add('Open link in new tab', () => openTab(acc.id, linkURL, { after: tab.id, activate: false }));
    }
    if (linkURL) add('Copy link address', () => clipboard.writeText(linkURL));

    const canCopySelection = selectionText && editFlags.canCopy;
    if (items.length && (isEditable || canCopySelection)) items.push({ type: 'separator' });
    if (isEditable) add('Cut', () => wc.cut(), editFlags.canCut === true);
    if (isEditable || canCopySelection) add('Copy', () => wc.copy(), editFlags.canCopy === true);
    if (isEditable) add('Paste', () => wc.paste(), editFlags.canPaste === true);

    if (items.length) Menu.buildFromTemplate(items).popup({ window: win, sourceType: menuSourceType });
  });

  // Clicking into the page tucks the sidebar away
  wc.on('focus', () => {
    if (!immersive && sidebarOpen()) setSidebarOpen(false, { focus: false });
    else if (immersive && !edgeSidebar() && sidebarTransientOpen) setSidebarOpen(false, { focus: false, transient: true });
  });

  // Per-account zoom
  wc.on('did-finish-load', () => {
    const a = accountById(acc.id);
    if (a) wc.setZoomFactor(a.zoom || 1);
    if (a && recordablePage) recentUrls.retitle(a.id, { url: wc.getURL(), title: wc.getTitle() });
  });

  wc.on('did-start-loading', () => { loadingTabs.add(tab.id); schedulePush(); });
  wc.on('did-stop-loading', () => { loadingTabs.delete(tab.id); schedulePush(); });

  // Keep the address bar, tab strip, title and chat tools in step with the page
  const onNav = () => {
    syncTab(tab, wc);
    saveSoon();
    if (isActive()) updateTitle();
    schedulePush();
  };
  wc.on('did-navigate', (_e, url, status) => {
    recordablePage = isHttp(url) && status < 400;
    if (recordablePage && accountById(acc.id)) recentUrls.record(acc.id, { url, title: wc.getTitle() });
    onNav();
  });
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return;
    if (recordablePage && accountById(acc.id)) recentUrls.record(acc.id, { url, title: wc.getTitle() });
    onNav();
  });
  wc.on('page-title-updated', () => {
    if (recordablePage && accountById(acc.id)) recentUrls.retitle(acc.id, { url: wc.getURL(), title: wc.getTitle() });
    onNav();
  });

  // Offline / failed load: show a retry page instead of a blank view
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || String(url).startsWith('file:')) return;
    if (isHttp(url)) { tab.url = url; saveSoon(); }
    wc.loadFile(renderer('error', 'index.html'), { query: { url, desc, code: String(code) } });
  });

  if (tab.url) load(wc, tab.url);
  else loadHome(wc, acc);
  win.contentView.addChildView(view);
  raiseOverlays();
  return view;
}

function layoutTop(width = win.getContentSize()[0]) {
  const y = immersive ? topOffset : 0;
  const visible = !immersive || y > -topHeight;
  chromeView?.setBounds({ x: 0, y, width, height: titleHeight });
  tabbar.setBounds({ x: 0, y: y + titleHeight, width, height: TABBAR_H });
  chromeView?.setVisible(visible);
  tabbar.setVisible(visible);
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  layoutTop(w);
  // In immersive mode the top controls overlay the full-height sidebar when visible.
  const sidebarY = immersive ? 0 : titleHeight;
  const sidebarHeight = Math.max(0, h - sidebarY);
  if (sidebarShown) {
    sidebar.setBounds({ x: 0, y: sidebarY, width: SIDEBAR_VIEW_W, height: sidebarHeight });
  } else {
    const y = sidebarY + Math.max(0, Math.round((sidebarHeight - PILL_BOX_H) / 2));
    sidebar.setBounds({ x: 0, y, width: HANDLE_COL_W, height: Math.min(PILL_BOX_H, sidebarHeight) });
  }
  sidebar.setVisible(!edgeSidebar() || sidebarShown);
  // Pages sit under the tab strip; the sidebar floats over them
  const pageY = immersive ? 0 : topHeight;
  const page = { x: 0, y: pageY, width: w, height: Math.max(0, h - pageY) };
  tabViews.forEach((v) => v.setBounds(page));
  if (historyPanel) {
    const x = immersive || edgeSidebar() ? 0 : sidebarShown ? SIDEBAR_VIEW_W : HANDLE_COL_W;
    historyPanel.view.setBounds({ ...page, x, width: Math.max(0, w - x) });
  }
  if (downloadsOpen) layoutDownloads();
  if (tabPrompt) tabPrompt.view.setBounds({ x: 0, y: 0, width: w, height: h });
}

const browsingContents = () => tabPrompt?.view.webContents || (downloadsOpen && downloadsView.webContents)
  || historyPanel?.view.webContents || activeWc();

function isVisibleFocusTarget(wc) {
  if (!wc || wc.isDestroyed()) return false;
  if (wc === chromeView?.webContents) return !immersive || topOffset + titleHeight > 0;
  if (wc === tabbar?.webContents) return !immersive || topOffset + topHeight > 0;
  if (wc === sidebar?.webContents) return sidebarOpen();
  if (wc === downloadsView?.webContents) return downloadsOpen;
  return wc === tabPrompt?.view.webContents || wc === historyPanel?.view.webContents || (!historyPanel && wc === activeWc());
}

function recoverWindowFocus() {
  if (lastFocusedContents && !isVisibleFocusTarget(lastFocusedContents)) browsingContents()?.focus();
}

function updateTopOffset(offset) {
  if (topOffset === offset) return;
  const focusedChrome = offset === -topHeight && [chromeView?.webContents, tabbar.webContents]
    .some((wc) => wc && (wc.isFocused() || wc === lastFocusedContents));
  topOffset = offset;
  layoutTop();
  if (focusedChrome && win.isFocused()) browsingContents()?.focus();
}

function trackEdges() {
  const now = performance.now();
  const point = screen.getCursorScreenPoint();
  const bounds = win.getContentBounds();
  if (immersive) trackTopEdge(point, bounds, now);
  if (edgeSidebar()) trackSidebarEdge(point, bounds, now);
}

function trackTopEdge(point, bounds, now) {
  const revealed = topEdge.update(point, bounds, now, Boolean(chromePopup));
  if (revealed !== topRevealed) {
    topRevealed = revealed;
    const to = revealed ? 0 : -topHeight;
    const reduce = reducedMotion();
    topMotion = reduce ? null : { from: topOffset, to, start: now };
    if (reduce) updateTopOffset(to);
    if (downloadsOpen) layoutDownloads();
  }
  if (topMotion) {
    const offset = slidePosition(topMotion.from, topMotion.to, now - topMotion.start);
    if (offset === topMotion.to) topMotion = null;
    updateTopOffset(offset);
  }
}

function trackSidebarEdge(point, bounds, now) {
  if (manualSidebarOpen() || tabPrompt || chromePopup) return;
  if (blockLeftUntilExit) {
    if (!isLeftHot(point, bounds)) blockLeftUntilExit = false;
    else return;
  }
  const interacting = sidebarTransientOpen && sidebar.webContents.isFocused();
  const open = interacting || (settings.hoverOpen && leftEdge.update(point, bounds, now));
  if (open !== sidebarTransientOpen) setSidebarOpen(open, { focus: false, transient: true });
}

function syncEdgeTracking() {
  const canTrack = (immersive || (edgeSidebar() && settings.hoverOpen)) && !win.isDestroyed() && win.isVisible() && !win.isMinimized()
    && (win.isFocused() || Boolean(chromePopup));
  if (canTrack) {
    const interval = immersive ? 16 : 32;
    if (!immersiveTimer || interval !== edgeTrackingInterval) {
      clearInterval(immersiveTimer);
      immersiveTimer = setInterval(trackEdges, interval).unref();
      edgeTrackingInterval = interval;
    }
    trackEdges();
  } else {
    clearInterval(immersiveTimer);
    immersiveTimer = null;
    topMotion = null;
    topEdge.reset();
    leftEdge.reset();
    topRevealed = false;
    if (immersive && !win.isDestroyed()) {
      updateTopOffset(-topHeight);
      if (downloadsOpen) layoutDownloads();
    }
    if (!win.isDestroyed() && edgeSidebar() && sidebarTransientOpen) setSidebarOpen(false, { focus: false, transient: true });
  }
}

function toggleImmersive() {
  const chromeFocused = chromeView.webContents.isFocused() || tabbar.webContents.isFocused();
  const sidebarFocused = sidebar.webContents.isFocused();
  immersive = !immersive;
  if (chromePopup) {
    const menu = chromePopup;
    chromePopup = null;
    menu.closePopup(win);
  }
  topOffset = immersive ? -topHeight : 0;
  topMotion = null;
  topRevealed = false;
  topEdge.reset();
  leftEdge.reset();
  blockLeftUntilExit = false;
  sidebarHoverGeneration += 1;
  sidebarTransientOpen = false;
  immersiveSidebarOpen = false;
  clearTimeout(closeTimer);
  sidebarShown = sidebarOpen();
  raiseOverlays();
  layout();
  if ((immersive && chromeFocused) || (sidebarFocused && !sidebarOpen())) {
    browsingContents()?.focus();
  }
  syncEdgeTracking();
  pushState();
}

function updateTitle() {
  const a = activeAccount();
  if (!a || !win || win.isDestroyed()) return;
  const wc = activeWc();
  const t = wc ? wc.getTitle() : '';
  win.setTitle(t ? `${label(a)} – ${t}` : label(a));
  pushChrome();
}

function showActive(focusPage = true) {
  const acc = activeAccount();
  if (tabPrompt && tabPrompt.accountId !== acc.id) closeTabPrompt(false);
  const tab = activeTabOf(acc);
  if (historyPanel && (historyPanel.accountId !== acc.id || historyPanel.tabId !== tab.id)) closeHistory(false);
  const view = ensureTabView(acc, tab);
  tabViews.forEach((v) => v.setVisible(!historyPanel && v === view));
  updateTitle();
  layout();
  if (focusPage && !tabPrompt) (historyPanel?.view.webContents || view.webContents).focus();
}

function disposeTab(tabId) {
  const view = tabViews.get(tabId);
  tabViews.delete(tabId);
  loadingTabs.delete(tabId);
  if (!view) return;
  try { win.contentView.removeChildView(view); } catch { /* already gone */ }
  if (!view.webContents.isDestroyed()) view.webContents.close();
}

// The slide itself is a CSS transition inside the sidebar page. Here we only switch the view between
// full size (open) and pill-only (collapsed), after the slide has finished.
function setSidebarOpen(open, { focus = true, transient = false, temporary = false } = {}) {
  const wasOpen = sidebarOpen();
  const oldHoverGeneration = sidebarHoverGeneration;
  if (transient || (immersive && temporary)) {
    sidebarTransientOpen = open && !manualSidebarOpen();
  } else {
    if (immersive) immersiveSidebarOpen = open;
    else if (settings.sidebarOpen !== open) {
      settings.sidebarOpen = open;
      saveSoon();
    }
    sidebarTransientOpen = false;
    sidebarHoverGeneration += 1;
    blockLeftUntilExit = !open;
    leftEdge.reset();
  }
  const shown = sidebarOpen();
  if (wasOpen !== shown) {
    clearTimeout(closeTimer);
    if (shown) {
      sidebarShown = true;
      layout();
    } else if (reducedMotion()) {
      sidebarShown = false;
      layout();
    } else {
      closeTimer = setTimeout(() => {
        sidebarShown = false;
        layout();
      }, SLIDE_MS);
    }
    pushState();
  } else if (oldHoverGeneration !== sidebarHoverGeneration) pushSidebar();
  if (focus && shown) sidebar.webContents.focus();
  else if (focus && sidebar.webContents.isFocused()) browsingContents()?.focus();
}

function setSidebarStyle(style) {
  if (!['edge', 'compact'].includes(style) || style === settings.sidebarStyle) return;
  settings.sidebarStyle = style;
  sidebarHoverGeneration += 1;
  leftEdge.reset();
  blockLeftUntilExit = true;
  if (sidebarTransientOpen) setSidebarOpen(false, { transient: true });
  save();
  layout();
  pushState();
  syncEdgeTracking();
}

function toggleSidebar() {
  closeTabPrompt(false);
  setSidebarOpen(!sidebarOpen());
}

function findAccount() {
  closeTabPrompt(false);
  setSidebarOpen(true, { temporary: true });
  sidebar.webContents.send('focus-search');
}

function focusAddress() {
  closeTabPrompt(false);
  setSidebarOpen(true, { temporary: true });
  sidebar.webContents.send('focus-address');
}

// Page tab state includes display labels and loading status; loading is not saved.
function tabForPage(t) {
  return { id: t.id, title: tabLabel(t), url: t.url, loading: loadingTabs.has(t.id), chat: Boolean(adapterFor(t.url)) };
}

function stateForSidebar() {
  const url = currentUrl();
  return {
    accounts: accounts.map((a) => ({ ...a, badge: badgeColor(a), tabs: a.tabs.map(tabForPage) })),
    activeId,
    open: sidebarOpen(),
    sidebarStyle: settings.sidebarStyle,
    sidebarHoverGeneration,
    immersive,
    hoverOpen: settings.hoverOpen,
    url,
    tools: Boolean(adapterFor(url)),
    maxTabs: MAX_TABS,
  };
}

function stateForTabbar() {
  const a = activeAccount();
  return {
    account: { id: a.id, name: a.name, emoji: a.emoji, badge: badgeColor(a) },
    tabs: a.tabs.map(tabForPage),
    activeTab: a.activeTab,
    historyOpen: Boolean(historyPanel),
    open: sidebarOpen(),
    immersive,
    maxTabs: MAX_TABS,
  };
}

function pushState() {
  pushSidebar();
  pushTabbar();
  if (historyPanel?.ready) historyPanel.view.webContents.send('history:state', stateForHistory());
  buildMenu();
  rebuildTray();
}

function pushSidebar() {
  if (sidebar && !sidebar.webContents.isDestroyed()) sidebar.webContents.send('state', stateForSidebar());
}

function pushTabbar() {
  if (tabbar && !tabbar.webContents.isDestroyed()) tabbar.webContents.send('tabs-state', stateForTabbar());
}

// Debounce tab state updates from page events.
function schedulePush() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushState, 100);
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
  const tab = makeTab('');
  const acc = { id: newId(), name: clean, url: home, color: '', emoji: '', zoom: 1, tabs: [tab], activeTab: tab.id };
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
  if (response !== 0 || accounts.length <= 1 || !accountById(id)) return;

  // Stop new tabs and account switches before yielding to session cleanup.
  accounts = accounts.filter((a) => a.id !== id);
  acc.tabs.forEach((t) => disposeTab(t.id));
  recentUrls.removeAccount(id);
  pastSearches.removeAccount(id);
  if (activeId === id) activeId = accounts[0].id;
  save();
  showActive();
  pushState();
  try {
    await session.fromPartition(partitionOf(id)).clearStorageData();
  } catch { /* ignore */ }
}

const downloadDir = () => settings.downloadDir || app.getPath('downloads');
const tilde = (p) => { const home = os.homedir(); return p === home || p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p; };

function stateForDownloads() {
  return { ...downloads.snapshot(), folder: tilde(downloadDir()), ask: settings.askDownloadLocation, open: downloadsOpen };
}

// Send download state to the tab strip and list.
function pushDownloads(snapshot) {
  const state = snapshot ? { ...snapshot, folder: tilde(downloadDir()), ask: settings.askDownloadLocation, open: downloadsOpen } : stateForDownloads();
  [tabbar, downloadsView].forEach((v) => {
    if (v && !v.webContents.isDestroyed()) v.webContents.send('downloads-state', state);
  });
}

// The panel hangs under the strip at the right edge. Only its list scrolls.
function layoutDownloads() {
  const [w, h] = win.getContentSize();
  const y = immersive && !topRevealed ? 0 : topHeight - 6;
  const width = Math.min(DL_VIEW_W, Math.max(0, w - 8));
  const height = Math.min(DL_VIEW_H, Math.max(0, h - y - 8));
  downloadsView.setBounds({ x: w - width, y, width, height });
}

function showDownloads() {
  closeTabPrompt(false);
  downloadsOpen = true;
  layoutDownloads();
  win.contentView.addChildView(downloadsView);
  pushDownloads();
  downloadsView.webContents.focus(); // so that clicking elsewhere takes focus away and closes it
}

function hideDownloads({ refocus = false } = {}) {
  if (!downloadsOpen) return;
  downloadsOpen = false;
  try { win.contentView.removeChildView(downloadsView); } catch { /* already gone */ }
  pushDownloads();
  if (refocus) (historyPanel?.view.webContents || activeWc())?.focus();
}

function toggleDownloads() {
  if (downloadsOpen) return hideDownloads();
  // Clicking the button while the list is open first takes focus away from the list, which closes it.
  // Without this the same click would open it again straight away.
  if (Date.now() - downloadsBlurAt < 250) return undefined;
  return showDownloads();
}

function showInFolder(id) {
  const file = downloads.pathOf(id);
  if (file && fs.existsSync(file)) shell.showItemInFolder(file);
  else toast('That file has been moved or deleted', 'warn');
}

async function openDownloadFolder() {
  const dir = downloadDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
  const problem = await shell.openPath(dir); // empty text means it worked
  if (problem) toast('Could not open the folder', 'warn');
}

async function chooseDownloadFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Download folder',
    defaultPath: downloadDir(),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || !filePaths[0]) return;
  settings.downloadDir = filePaths[0];
  save();
  pushDownloads();
  toast(`Downloads now go to ${tilde(filePaths[0])}`);
}

function setAskDownload(value) {
  settings.askDownloadLocation = Boolean(value);
  save();
  pushDownloads();
}

const hourMs = 60 * 60 * 1000;
const historyRanges = [
  { id: 'hour', label: 'Past hour', ms: hourMs },
  { id: 'day', label: 'Past day (24 hours)', ms: 24 * hourMs },
  { id: 'week', label: 'Past 7 days', ms: 7 * 24 * hourMs },
  { id: 'four-weeks', label: 'Past 4 weeks', ms: 28 * 24 * hourMs },
  { id: 'all', label: 'All time', ms: null },
];

function stateForHistory() {
  const acc = accountById(historyPanel.accountId);
  const visits = recentUrls.list(acc.id).map(({ url, title, visitedAt }) => ({
    kind: 'visit', key: url, title: title || url, url, visitedAt, chat: adapterFor(url)?.id === 'claude',
  }));
  const searches = pastSearches.list(acc.id).map(({ query, searchedAt }) => ({
    kind: 'search', key: query, title: query, url: googleSearch(query).url, visitedAt: searchedAt,
  }));
  return { account: paletteAccount(acc), entries: [...visits, ...searches].sort((a, b) => b.visitedAt - a.visitedAt), ranges: historyRanges };
}

function showHistory(clear = false) {
  closeTabPrompt(false);
  hideDownloads();
  if (historyPanel) {
    historyPanel.view.webContents.focus();
    if (clear) {
      if (historyPanel.ready) historyPanel.view.webContents.send('history:show-clear');
      else historyPanel.clearOnLoad = true;
    }
    return;
  }
  const view = makeView({ webPreferences: {
    preload: preload('history.js'), contextIsolation: true, nodeIntegration: false,
  } });
  const panel = { view, accountId: activeId, tabId: activeTab().id, clearOnLoad: clear, ready: false };
  historyPanel = panel;
  tabViews.forEach((tab) => tab.setVisible(false));
  raiseOverlays();
  layout();
  pushTabbar();
  view.webContents.focus();
  view.webContents.loadFile(renderer('history', 'index.html')).then(() => {
    if (historyPanel !== panel) return;
    panel.ready = true;
    if (panel.clearOnLoad) view.webContents.send('history:show-clear');
  }).catch(() => { if (historyPanel === panel) closeHistory(); });
}

function closeHistory(refocus = true) {
  if (!historyPanel) return;
  const { view } = historyPanel;
  historyPanel = null;
  if (!win.isDestroyed()) {
    win.contentView.removeChildView(view);
    const site = tabViews.get(activeTab()?.id);
    site?.setVisible(true);
    if (refocus) site?.webContents.focus();
    pushTabbar();
  }
  if (!view.webContents.isDestroyed()) view.webContents.close();
}

function toggleHistory() {
  closeTabPrompt(false);
  if (historyPanel) closeHistory();
  else showHistory();
}

const isHistoryPanel = (sender) => Boolean(historyPanel && sender === historyPanel.view.webContents && historyPanel.accountId === activeId);

function openHistoryEntry(sender, kind, key) {
  if (!isHistoryPanel(sender)) return;
  const entry = stateForHistory().entries.find((row) => row.kind === kind && row.key === key);
  if (!entry) return;
  const tab = openTab(activeId, entry.url, { after: activeTab().id });
  if (tab && entry.kind === 'search') pastSearches.record(activeId, entry.key);
}

function canOpenTab(acc) {
  if (!acc) return false;
  if (acc.tabs.length < MAX_TABS) return true;
  toast(`You can have up to ${MAX_TABS} tabs in one account. Close one first.`, 'warn');
  return false;
}

// Insert after the supplied tab or append. An empty URL loads the account start page.
function openTab(accountId, url = '', { activate = true, after = null } = {}) {
  const acc = accountById(accountId);
  if (!canOpenTab(acc)) return null;
  const tab = addTab(acc, url, after);
  if (activate) acc.activeTab = tab.id;
  save();
  if (accountId === activeId) {
    if (activate) {
      showActive();
    } else {
      ensureTabView(acc, tab); // starts loading in the background
      tabViews.forEach((v) => v.setVisible(!historyPanel && v === tabViews.get(activeTab().id)));
      layout();
    }
  }
  pushState();
  return tab;
}

function newTab() {
  if (tabPrompt) {
    tabPrompt.view.webContents.focus();
    return;
  }
  const acc = activeAccount();
  if (!canOpenTab(acc)) return;
  const previousFocus = [sidebar.webContents, tabbar.webContents, historyPanel?.view.webContents, activeWc()].find((wc) => wc?.isFocused());
  hideDownloads();
  const view = makeView({
    webPreferences: {
      preload: preload('new-tab.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  tabPrompt = { view, accountId: acc.id, after: activeTabOf(acc).id, previousFocus };
  view.setBackgroundColor('#00000000');
  win.contentView.addChildView(view);
  layout();
  view.webContents.focus();
  view.webContents.loadFile(renderer('new-tab', 'index.html')).catch(() => {
    if (tabPrompt?.view === view) closeTabPrompt();
  });
}

function closeTabPrompt(restoreFocus = true) {
  if (!tabPrompt) return;
  cancelTabSuggestions();
  const { view, previousFocus } = tabPrompt;
  tabPrompt = null;
  if (!win.isDestroyed()) win.contentView.removeChildView(view);
  if (!view.webContents.isDestroyed()) view.webContents.close();
  if (restoreFocus && !win.isDestroyed()) {
    const target = isVisibleFocusTarget(previousFocus) ? previousFocus : browsingContents();
    target?.focus();
  }
}

const isTabPrompt = (sender) => Boolean(tabPrompt && sender === tabPrompt.view.webContents);
const paletteAccount = (acc) => ({ id: acc.id, name: acc.name, badge: badgeColor(acc) });

function cancelTabSuggestions() {
  if (!tabPrompt?.suggestionsRequest) return;
  tabPrompt.suggestionsRequest.abort();
  tabPrompt.suggestionsRequest = null;
}

async function tabSuggestions(sender, text) {
  if (!isTabPrompt(sender)) return [];
  cancelTabSuggestions();
  if (settings.googleSuggestions !== true) return [];
  const prompt = tabPrompt;
  const request = new AbortController();
  prompt.suggestionsRequest = request;
  try {
    const rows = await googleSuggestions.suggest(text, { signal: request.signal });
    return prompt === tabPrompt && prompt.suggestionsRequest === request && settings.googleSuggestions === true ? rows : [];
  } finally {
    if (prompt.suggestionsRequest === request) prompt.suggestionsRequest = null;
  }
}

function setGoogleSuggestions(value) {
  cancelTabSuggestions();
  settings.googleSuggestions = value === true;
  save();
  buildMenu();
  tabPrompt?.view.webContents.send('tabs:prompt-suggestions-setting', settings.googleSuggestions);
}

function resolveTabDestination(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (!text) return null;
  const url = toHttpUrl(text, { allowSearch: false });
  if (url) return { url, query: null };
  return googleSearch(text);
}

function googleSearch(input) {
  const query = typeof input === 'string' ? input.trim() : '';
  if (!query) return null;
  const search = new URL('https://www.google.com/search');
  search.searchParams.set('q', query);
  return { url: search.href, query };
}

function submitTabPrompt(sender, input) {
  if (!isTabPrompt(sender)) return;
  const destination = resolveTabDestination(input);
  if (!destination) return;
  return openPromptDestination(accountById(tabPrompt.accountId), destination);
}

function openPromptDestination(acc, destination) {
  if (!acc) return { ok: false, message: 'That account is no longer available.' };
  if (acc.tabs.length >= MAX_TABS) return { ok: false, message: `${acc.name} has ${MAX_TABS} tabs. Close one first.` };
  const otherAccount = acc.id !== tabPrompt.accountId;
  const after = otherAccount ? activeTabOf(acc).id : tabPrompt.after;
  closeTabPrompt(false);
  const tab = openTab(acc.id, destination.url, { after });
  if (destination.query) pastSearches.record(acc.id, destination.query);
  if (otherAccount) switchTab(tab.id);
  return { ok: true };
}

function claudeQuickAction(acc) {
  const adapter = adapterFor(acc.url || currentUrl());
  return adapter?.id === 'claude' ? adapter.newChatUrl : '';
}

function runTabPromptAction(sender, action, payload) {
  if (!isTabPrompt(sender)) return;
  const acc = accountById(tabPrompt.accountId);
  if (action === 'home') return openPromptDestination(acc, { url: '', query: null });
  if (action === 'claude') {
    const url = claudeQuickAction(acc);
    if (url) return openPromptDestination(acc, { url, query: null });
  }
  if (action === 'other-account' && payload?.accountId !== acc.id) {
    const target = accountById(payload?.accountId);
    return openPromptDestination(target, resolveTabDestination(payload?.text) || { url: '', query: null });
  }
  return { ok: false, message: 'That action is not available.' };
}

function switchTab(tabId, { focus = true } = {}) {
  const acc = accountOfTab(tabId);
  if (!acc) return;
  closeHistory(false);
  acc.activeTab = tabId;
  activeId = acc.id;
  save();
  showActive(focus);
  pushState();
}

function closeTab(tabId = activeTab()?.id) {
  const acc = accountOfTab(tabId);
  if (!acc) return;
  const plan = planClose(acc, tabId);
  if (plan.kind === 'none') return;

  if (plan.kind === 'reset') {
    // Reset the final tab to the account start page.
    const tab = tabById(acc, tabId);
    tab.url = '';
    tab.title = '';
    const wc = liveWc(tabId);
    if (wc) loadHome(wc, acc);
  } else {
    disposeTab(tabId);
    acc.tabs = acc.tabs.filter((t) => t.id !== tabId);
    acc.activeTab = plan.next;
  }
  save();
  if (acc.id === activeId) showActive(false);
  pushState();
}

function cycleTab(dir) {
  const acc = activeAccount();
  if (acc.tabs.length > 1) switchTab(cycle(acc, dir));
}

function navigate(action) {
  closeTabPrompt();
  closeHistory();
  const wc = activeWc();
  if (!wc) return;
  const nh = wc.navigationHistory;
  if (action === 'back' && nh.canGoBack()) nh.goBack();
  else if (action === 'forward' && nh.canGoForward()) nh.goForward();
  else if (action === 'reload') {
    if (wc.getURL().startsWith('file:')) {
      // leaving the start or error page: retry the address that failed, or go to the start page
      const t = activeTab();
      if (t && t.url) load(wc, t.url);
      else loadHome(wc, activeAccount());
    } else {
      wc.reload();
    }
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
  const wc = activeWc();
  if (!wc) return;
  const url = toHttpUrl(text, { allowSearch: true });
  if (!url) {
    toast('Enter a web address or a search term', 'warn');
    return;
  }
  closeHistory(false);
  load(wc, url);
  wc.focus();
}

function setZoom(factor) {
  const acc = activeAccount();
  if (!acc) return;
  acc.zoom = Math.min(3, Math.max(0.5, Math.round(factor * 100) / 100));
  acc.tabs.forEach((t) => liveWc(t.id)?.setZoomFactor(acc.zoom)); // the whole account shares one zoom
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

  const wc = activeWc();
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
  toggleSidebar,
  setZoom,
  openDevTools: () => activeWc()?.openDevTools({ mode: 'detach' }),
  toggleDownloads,
  toggleHistory,
  toggleImmersive: customFrame ? toggleImmersive : undefined,
  showClearHistory: () => showHistory(true),
  setAskDownload,
  chooseDownloadFolder,
  setGoogleSuggestions,
  setBlockAds: (value) => {
    settings.blockAds = value === true;
    save();
    buildMenu();
    toast('Reload the page to apply the ad blocking change.', 'info');
  },
  newTab,
  closeTab: () => (tabPrompt ? closeTabPrompt() : historyPanel ? closeHistory() : closeTab()),
  nextTab: () => { closeTabPrompt(); cycleTab(1); },
  prevTab: () => { closeTabPrompt(); cycleTab(-1); },
  setHoverOpen: (value) => {
    settings.hoverOpen = value;
    sidebarHoverGeneration += 1;
    if (!value && sidebarTransientOpen && !sidebar.webContents.isFocused()) setSidebarOpen(false, { focus: false, transient: true });
    save();
    pushState();
    syncEdgeTracking();
  },
  setCloseToTray: (value) => { settings.closeToTray = value; save(); },
  showWindow,
  quit: quitApp,
};

function menuContext() {
  return {
    accounts,
    activeId,
    settings,
    immersive,
    hasTools: Boolean(adapterFor(currentUrl())),
    zoom: accountById(activeId)?.zoom || 1,
    actions: menuActions,
  };
}

function buildMenu() {
  appMenuTemplate = buildAppMenuTemplate(menuContext());
  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate));
  if (customFrame && win && !win.isDestroyed()) win.removeMenu();
  pushChrome();
}

function stateForChrome() {
  return { title: win.getTitle() || APP_NAME, maximized: win.isMaximized(), menus: appMenuTemplate.map((item) => item.label) };
}

function pushChrome() {
  if (chromeView && !chromeView.webContents.isDestroyed() && !win.isDestroyed()) chromeView.webContents.send('chrome:state', stateForChrome());
}

const fromChrome = (sender) => Boolean(chromeView && sender === chromeView.webContents && !win.isDestroyed());

function openChromeMenu(id, x, y) {
  const group = appMenuTemplate.find((item) => item.label === id);
  if (!group || !Number.isFinite(x) || !Number.isFinite(y) || (immersive && !topRevealed)) return;
  const bounds = win.getContentBounds();
  const menu = Menu.buildFromTemplate(group.submenu);
  chromePopup?.closePopup(win);
  chromePopup = menu;
  menu.popup({
    window: win,
    x: bounds.x + Math.max(0, Math.min(bounds.width - 1, Math.round(x))),
    y: bounds.y + Math.max(0, Math.min(titleHeight, Math.round(y)) + (immersive ? topOffset : 0)),
    callback: () => {
      if (chromePopup !== menu) return;
      chromePopup = null;
      syncEdgeTracking();
    },
  });
}

ipcMain.handle('chrome:get', ({ sender }) => { if (fromChrome(sender)) return stateForChrome(); });
ipcMain.handle('chrome:menu', ({ sender }, id, x, y) => { if (fromChrome(sender)) openChromeMenu(id, x, y); });
ipcMain.handle('chrome:action', ({ sender }, action) => {
  if (!fromChrome(sender)) return;
  if (action === 'minimize') win.minimize();
  else if (action === 'maximize-toggle') {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  } else if (action === 'close') win.close();
});
ipcMain.handle('accounts:get', () => stateForSidebar());
ipcMain.handle('accounts:switch', (_e, id) => switchTo(id));
ipcMain.handle('accounts:add', (_e, name, url) => addAccount(name, url));
ipcMain.handle('accounts:update', (_e, id, patch) => updateAccount(id, patch));
ipcMain.handle('accounts:remove', (_e, id) => removeAccount(id));
ipcMain.handle('accounts:reorder', (_e, ids) => reorderAccounts(ids));
ipcMain.handle('tabs:get', () => stateForTabbar());
ipcMain.handle('tabs:new', () => newTab());
ipcMain.handle('tabs:prompt-get', ({ sender }) => {
  if (!isTabPrompt(sender)) return;
  const acc = accountById(tabPrompt.accountId);
  return { account: paletteAccount(acc), googleSuggestions: settings.googleSuggestions === true, quickActions: {
    claude: Boolean(claudeQuickAction(acc)), otherAccounts: accounts.filter((a) => a !== acc).map(paletteAccount),
  } };
});
ipcMain.handle('tabs:prompt-submit', ({ sender }, input) => submitTabPrompt(sender, input));
ipcMain.handle('tabs:prompt-search', ({ sender }, input) => {
  if (!isTabPrompt(sender)) return;
  const destination = googleSearch(input);
  if (destination) return openPromptDestination(accountById(tabPrompt.accountId), destination);
});
ipcMain.handle('tabs:prompt-action', ({ sender }, action, payload) => runTabPromptAction(sender, action, payload));
ipcMain.handle('tabs:prompt-suggest', ({ sender }, text) => tabSuggestions(sender, text));
ipcMain.handle('tabs:prompt-suggest-cancel', ({ sender }) => {
  if (isTabPrompt(sender)) cancelTabSuggestions();
});
ipcMain.handle('tabs:prompt-history', ({ sender }, text) => {
  if (!isTabPrompt(sender)) return;
  const { accountId } = tabPrompt;
  return { urls: recentUrls.find(accountId, text), searches: pastSearches.find(accountId, text) };
});
ipcMain.handle('tabs:prompt-cancel', ({ sender }) => {
  if (isTabPrompt(sender)) closeTabPrompt();
});
ipcMain.handle('tabs:switch', (_e, tabId, opts) => switchTab(tabId, opts));
ipcMain.handle('tabs:close', (_e, tabId) => closeTab(tabId));
ipcMain.handle('history:toggle', ({ sender }) => { if (sender === tabbar?.webContents) toggleHistory(); });
ipcMain.handle('history:get', ({ sender }) => { if (isHistoryPanel(sender)) return stateForHistory(); });
ipcMain.handle('history:close', ({ sender }) => { if (isHistoryPanel(sender)) closeHistory(); });
ipcMain.handle('history:open', ({ sender }, kind, key) => openHistoryEntry(sender, kind, key));
ipcMain.handle('history:remove', ({ sender }, kind, key) => {
  if (!isHistoryPanel(sender) || typeof key !== 'string') return;
  if (kind === 'visit') recentUrls.remove(activeId, key);
  else if (kind === 'search') pastSearches.remove(activeId, key);
  else return;
  return stateForHistory();
});
ipcMain.handle('history:clear', ({ sender }, id) => {
  if (!isHistoryPanel(sender)) return;
  const range = historyRanges.find((option) => option.id === id);
  if (!range) return;
  const cutoff = range.ms === null ? -Infinity : Date.now() - range.ms;
  let removed = 0;
  let failed = false;
  for (const store of [recentUrls, pastSearches]) {
    try { removed += store.clearSince(activeId, cutoff); }
    catch { failed = true; }
  }
  const state = stateForHistory();
  if (!failed) return state;
  const clearError = removed ? 'Some entries were cleared, but the rest could not be saved. Try again.'
    : 'Could not clear history. Your saved entries are still here. Try again.';
  return { ...state, clearError };
});
ipcMain.handle('downloads:get', () => stateForDownloads());
ipcMain.handle('downloads:toggle', () => toggleDownloads());
ipcMain.handle('downloads:hide', () => hideDownloads({ refocus: true }));
ipcMain.handle('downloads:pause', (_e, id) => downloads.togglePause(String(id)));
ipcMain.handle('downloads:cancel', (_e, id) => downloads.cancel(String(id)));
ipcMain.handle('downloads:retry', (_e, id) => {
  if (!downloads.retry(String(id))) toast('This one cannot be retried. Start it again from the website.', 'warn');
});
ipcMain.handle('downloads:remove', (_e, id) => downloads.remove(String(id)));
ipcMain.handle('downloads:clear', () => downloads.clearFinished());
ipcMain.handle('downloads:show', (_e, id) => showInFolder(String(id)));
ipcMain.handle('downloads:folder', () => openDownloadFolder());
ipcMain.handle('sidebar:toggle', () => toggleSidebar());
ipcMain.handle('sidebar:set', ({ sender }, open, generation) => {
  if (sender !== sidebar?.webContents || edgeSidebar() || generation !== sidebarHoverGeneration || typeof open !== 'boolean') return;
  if (open && (!settings.hoverOpen || !activeBrowserWindow())) return;
  if (!open && !sidebarTransientOpen) return;
  setSidebarOpen(open, { focus: !open && activeBrowserWindow(), transient: true });
});
ipcMain.handle('sidebar:style', ({ sender }, style) => { if (sender === sidebar?.webContents) setSidebarStyle(style); });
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
    ...(customFrame ? { frame: false, autoHideMenuBar: true } : {}),
    title: APP_NAME,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1A1B23' : '#F3F2FE', // the colour behind the tab strip
    icon: asset('icons', 'icon.png'),
  });
  if (customFrame) {
    win.removeMenu();
    win.webContents.on('before-input-event', (event, input) => dispatchShortcut(event, input, appMenuTemplate));
  }
  if (settings.maximized) win.maximize();

  sidebarShown = sidebarOpen();

  sidebar = makeView({
    webPreferences: {
      preload: preload('sidebar.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  sidebar.setBackgroundColor('#00000000'); // transparent: only the card and the pill are visible
  win.contentView.addChildView(sidebar);
  sidebar.webContents.loadFile(renderer('sidebar', 'index.html'));

  toastView = makeView({
    webPreferences: {
      preload: preload('toast.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  toastView.setBackgroundColor('#00000000');
  toastView.webContents.loadFile(renderer('toast', 'index.html'));

  tabbar = makeView({
    webPreferences: {
      preload: preload('tabs.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.contentView.addChildView(tabbar);
  tabbar.webContents.loadFile(renderer('tabs', 'index.html'));

  downloadsView = makeView({
    webPreferences: {
      preload: preload('downloads.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  downloadsView.setBackgroundColor('#00000000'); // transparent: only the card is visible
  downloadsView.webContents.loadFile(renderer('downloads', 'index.html'));
  downloadsView.webContents.on('blur', () => {
    if (!downloadsOpen) return;
    downloadsBlurAt = Date.now();
    hideDownloads();
  });

  const trackBounds = () => {
    if (!win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) {
      settings.bounds = win.getNormalBounds();
    }
    settings.maximized = win.isMaximized();
    pushChrome();
    saveSoon();
  };
  win.on('resize', () => { layout(); trackBounds(); });
  win.on('move', trackBounds);
  win.on('maximize', trackBounds);
  win.on('unmaximize', trackBounds);
  for (const event of ['blur', 'hide', 'minimize']) win.on(event, () => {
    sidebarHoverGeneration += 1;
    if (sidebarTransientOpen) setSidebarOpen(false, { focus: false, transient: true });
    else pushSidebar();
  });
  for (const event of ['focus', 'blur', 'show', 'hide', 'minimize', 'restore', 'closed']) win.on(event, syncEdgeTracking);
  if (customFrame) win.on('focus', recoverWindowFocus);
  const closeTransient = () => { closeTabPrompt(false); closeHistory(false); };
  win.on('hide', closeTransient);
  win.on('closed', closeTransient);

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

  showActive(!sidebarOpen()); // sidebar open on start: don't steal focus
  if (customFrame) {
    chromeView = makeView({ webPreferences: { preload: preload('window-chrome.js'), contextIsolation: true, nodeIntegration: false } });
    raiseOverlays();
    layout();
    chromeView.webContents.loadFile(renderer('window-chrome', 'index.html'));
    win.on('closed', () => { if (!chromeView.webContents.isDestroyed()) chromeView.webContents.close(); });
  }
  syncEdgeTracking();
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
    recentUrls = createRecentUrls(path.join(app.getPath('userData'), 'recent-urls.json'));
    pastSearches = createPastSearches(path.join(app.getPath('userData'), 'past-searches.json'));
    downloads = createDownloads({
      dir: downloadDir,
      ask: () => settings.askDownloadLocation,
      accountName: (id) => accountById(id)?.name || '',
      historyFile: path.join(app.getPath('userData'), 'downloads.json'),
      onChange: pushDownloads,
      onStart: (item) => toast(`Downloading ${item.name}`, 'info'),
      onDone: (item) => {
        if (item.state === 'completed') toast(`Downloaded ${item.name}`);
        else if (item.state === 'failed') toast(`Download failed: ${item.name}`, 'warn');
      },
    });
    downloads.load();
    createWindow();
    createTray();
    buildMenu();
  });
}
