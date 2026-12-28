const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const { createFakeElectron } = require('./helpers/fake-electron');
const { loadData } = require('../src/main/store');

const fake = createFakeElectron();
const windowsOnly = { skip: process.platform !== 'win32' };
let pointer = { x: -700, y: 300 };
fake.electron.screen.getCursorScreenPoint = () => pointer;
fake.electron.systemPreferences = { getAnimationSettings: () => ({ prefersReducedMotion: Boolean(fake.log.reducedMotion) }) };
test.before(async () => {
  const load = Module._load;
  Module._load = function (request, ...args) { return request === 'electron' ? fake.electron : load.call(this, request, ...args); };
  try { require('../src/main/index.js'); } finally { Module._load = load; }
  await new Promise(setImmediate);
  win().getContentBounds = () => ({ x: -1100, y: 40, width: 1280, height: 860 });
  win().setFullScreen = () => { throw Error('immersive mode must not enter native fullscreen'); };
});

const win = () => fake.log.windows[0];
const menu = (group, label) => fake.log.menus.at(-1).find((m) => m.label === group)?.submenu.find((m) => m.label === label);
const chrome = () => fake.log.views.find((v) => v.opts.webPreferences?.preload?.endsWith('window-chrome.js'));
const site = () => fake.log.views.find((v) => v.opts.webPreferences?.partition);
const setSidebar = async (open) => {
  if ((await fake.handlers['accounts:get']()).open !== open) await fake.handlers['sidebar:toggle']();
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(predicate, note) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await pause(12);
  }
  assert.fail(note);
}

test('Windows starts with top-edge hover and F11 can show fixed controls', windowsOnly, () => {
  assert.equal(menu('View', 'Immersive mode')?.checked, true);
  assert.equal(chrome().visible, false);
  assert.deepEqual(site().bounds, { x: 0, y: 0, width: 1280, height: 860 });
  assert.equal(win().isFullScreen(), false);
  assert.equal(site().webContents.emit('before-input-event', { type: 'keyDown', key: 'F11' }), true);
  assert.equal(chrome().visible, true);
  assert.equal(site().bounds.y, 88);
});

test('F11 changes chrome layout without replacing the site or entering native fullscreen', windowsOnly, async () => {
  assert.equal(menu('View', 'Immersive mode')?.accelerator, 'F11');
  const before = site();
  assert.equal(before.webContents.emit('before-input-event', { type: 'keyDown', key: 'F11' }), true);
  assert.deepEqual(site().bounds, { x: 0, y: 0, width: 1280, height: 860 });
  assert.equal(chrome().visible, false);
  pointer = { x: -700, y: 41 }; // a window on a monitor left of the primary display
  await until(() => chrome().bounds.y === 0 && chrome().visible, 'hover reveals title and tabs');
  assert.deepEqual(site().bounds, { x: 0, y: 0, width: 1280, height: 860 });
  assert.equal(site(), before);
  assert.equal(win().isFullScreen(), false);

  await fake.handlers['chrome:menu']({ sender: chrome().webContents }, 'View', 30, 30);
  pointer = { x: -700, y: 450 };
  await pause(320);
  assert.equal(chrome().bounds.y, 0, 'a native popup pins the chrome');
  fake.log.popup.options.callback();
  await until(() => !chrome().visible, 'leaving top controls hides the chrome after the popup closes');
  menu('View', 'Immersive mode').click();
  assert.ok(chrome().visible);
  assert.equal(site().bounds.y, 88);
});

test('lifting reduced motion is optional and blur hides the immersive controls', windowsOnly, async () => {
  fake.log.reducedMotion = true;
  pointer = { x: -700, y: 41 };
  menu('View', 'Immersive mode').click();
  await until(() => chrome().visible, 'the first visible frame lands directly at the open position');
  assert.equal(chrome().bounds.y, 0);
  win().blurred = true;
  win().emit('blur');
  assert.equal(chrome().visible, false);
  win().blurred = false;
  win().emit('focus');
  await until(() => chrome().visible, 'focus resumes edge tracking');
  menu('View', 'Immersive mode').click();
  fake.log.reducedMotion = false;
});

test('the immersive left edge has no collapsed handle and does not steal focus', windowsOnly, async () => {
  await setSidebar(true);
  const sidebar = fake.log.views[0];
  const page = site().webContents;
  page.focus();
  pointer = { x: -700, y: 400 };
  menu('View', 'Immersive mode').click();
  assert.equal(sidebar.visible, false);
  pointer = { x: -1099, y: 400 };
  await until(() => sidebar.visible && sidebar.bounds.width === 330, 'left edge reveals the account list');
  assert.deepEqual(sidebar.bounds, { x: 0, y: 0, width: 330, height: 860 });
  assert.deepEqual(site().bounds, { x: 0, y: 0, width: 1280, height: 860 });
  assert.equal(fake.log.focused, page);
  sidebar.webContents.focus(); // e.g. the user put focus into the address field
  pointer = { x: -700, y: 500 };
  await pause(300);
  assert.ok(sidebar.visible, 'focused sidebar must not disappear while typing');
  page.focus();
  await until(() => !sidebar.visible, 'moving away hides the sidebar and its collapsed handle');
  menu('View', 'Immersive mode').click();
  assert.ok(sidebar.visible);
  assert.equal(sidebar.bounds.width, 330, 'normal mode restores its open preference');
});

test('Ctrl+B works in immersive mode even with hover disabled and restores a collapsed preference', windowsOnly, async () => {
  const sidebar = fake.log.views[0];
  const page = site().webContents;
  await setSidebar(false);
  menu('Settings', 'Open sidebar when hovering the left edge').click({ checked: false });
  pointer = { x: -1099, y: 400 };
  menu('View', 'Immersive mode').click();
  await pause(90);
  assert.equal(sidebar.visible, false);
  assert.equal(page.emit('before-input-event', { type: 'keyDown', key: 'b', control: true }), true);
  assert.ok(sidebar.visible);
  assert.equal(sidebar.bounds.width, 330);
  sidebar.webContents.emit('before-input-event', { type: 'keyDown', key: 'b', control: true });
  await until(() => !sidebar.visible, 'keyboard toggle can close the left edge');
  menu('View', 'Immersive mode').click();
  assert.equal(sidebar.visible, false, 'normal mode restores the collapsed edge style');
  assert.equal(sidebar.bounds.width, 42);
});

test('cancelling New Tab never restores focus to the hidden tab strip', windowsOnly, async (t) => {
  t.after(() => { if (menu('View', 'Immersive mode')?.checked) menu('View', 'Immersive mode').click(); });
  pointer = { x: -700, y: 41 };
  menu('View', 'Immersive mode').click();
  await until(() => chrome().visible && chrome().bounds.y === 0);
  const tabbar = fake.log.views[2].webContents;
  tabbar.focus();
  await fake.handlers['tabs:new']({ sender: tabbar });
  const popup = fake.log.views.find((v) => v.opts.webPreferences?.preload?.endsWith('new-tab.js'));
  pointer = { x: -700, y: 500 };
  await until(() => !chrome().visible);
  await fake.handlers['tabs:prompt-cancel']({ sender: popup.webContents });
  assert.equal(fake.log.focused, site().webContents);
  menu('View', 'Immersive mode').click();
});

test('reactivating the window gives focus back to content when chrome or a hovered sidebar was hidden', windowsOnly, async (t) => {
  t.after(() => { if (menu('View', 'Immersive mode')?.checked) menu('View', 'Immersive mode').click(); });
  menu('Settings', 'Open sidebar when hovering the left edge').click({ checked: true });
  pointer = { x: -700, y: 41 };
  menu('View', 'Immersive mode').click();
  const sidebar = fake.log.views[0];
  await until(() => chrome().visible && chrome().bounds.y === 0);
  for (const view of [chrome(), sidebar]) {
    if (view === sidebar) {
      pointer = { x: -1099, y: 400 };
      await until(() => sidebar.visible && sidebar.bounds.width === 330);
    }
    view.webContents.focus();
    view.webContents.emit('focus');
    fake.log.focused = win().webContents; // the child no longer reports focused on Alt+Tab
    win().blurred = true;
    win().emit('blur');
    pointer = { x: -700, y: 500 };
    win().blurred = false;
    win().emit('focus');
    assert.equal(fake.log.focused, site().webContents);
  }
  menu('View', 'Immersive mode').click();
});

test('Ctrl+L opens the sidebar temporarily and navigation dismisses it', windowsOnly, async (t) => {
  t.after(() => { if (menu('View', 'Immersive mode')?.checked) menu('View', 'Immersive mode').click(); });
  pointer = { x: -700, y: 500 };
  menu('View', 'Immersive mode').click();
  const sidebar = fake.log.views[0];
  site().webContents.emit('before-input-event', { type: 'keyDown', key: 'l', control: true });
  assert.equal(fake.log.focused, sidebar.webContents);
  await fake.handlers['nav:go']({ sender: sidebar.webContents }, 'example.org');
  assert.equal(site().webContents.getURL(), 'https://example.org/');
  await until(() => !sidebar.visible, 'address entry should not pin the sidebar');
  menu('View', 'Immersive mode').click();
});

test('normal mode reveals a collapsed sidebar at the left edge without stealing page focus', async () => {
  const sidebar = fake.log.views[0];
  const contents = site().webContents;
  const before = { ...site().bounds };
  pointer = { x: -700, y: 500 };
  await setSidebar(false);
  menu('Settings', 'Open sidebar when hovering the left edge').click({ checked: true });
  await until(() => !sidebar.visible, 'default Edge hover hides the collapsed view');
  contents.focus();
  pointer = { x: -1099, y: 700 }; // near the bottom, well outside the compact handle
  await until(() => sidebar.visible && sidebar.bounds.width === 330, 'normal mode reveals anywhere on the left edge');
  assert.equal(fake.log.focused, contents);
  assert.deepEqual(site().bounds, before);
  assert.equal(loadData(path.join(fake.userData, 'accounts.json')).settings.sidebarOpen, false);
  pointer = { x: -700, y: 500 };
  await until(() => !sidebar.visible, 'the normal sidebar closes on pointer exit');

  menu('Settings', 'Open sidebar when hovering the left edge').click({ checked: false });
  pointer = { x: -1099, y: 700 };
  await pause(100);
  assert.equal(sidebar.visible, false);
  menu('View', 'Toggle sidebar').click();
  assert.ok(sidebar.visible);
  menu('View', 'Toggle sidebar').click();
  await until(() => !sidebar.visible);
});

test('the sidebar can save Compact, which restores the handle in both window modes', async () => {
  const sidebar = fake.log.views[0];
  const state = () => fake.handlers['accounts:get']();
  const setStyle = (style, sender = sidebar.webContents) => fake.handlers['sidebar:style']?.({ sender }, style);
  pointer = { x: -700, y: 500 };
  assert.equal((await state()).sidebarStyle, 'edge');
  await setStyle('compact', site().webContents);
  await setStyle('invalid');
  assert.equal((await state()).sidebarStyle, 'edge');
  await setStyle('compact');
  assert.equal(loadData(path.join(fake.userData, 'accounts.json')).settings.sidebarStyle, 'compact');
  assert.equal(sidebar.visible, true);
  assert.equal(sidebar.bounds.width, 42);
  if (process.platform === 'win32') {
    menu('View', 'Immersive mode').click();
    assert.equal(sidebar.visible, true);
    assert.equal(sidebar.bounds.width, 42);
    menu('View', 'Immersive mode').click();
  }
  await setStyle('edge');
  assert.equal(sidebar.visible, false);
});

test('Compact hover closes on deactivation and cannot replay a stale open from before the mode change', windowsOnly, async () => {
  const sidebar = fake.log.views[0];
  const state = () => fake.handlers['accounts:get']();
  const send = (open, generation) => fake.handlers['sidebar:set']({ sender: sidebar.webContents }, open, generation);
  await fake.handlers['sidebar:style']({ sender: sidebar.webContents }, 'compact');
  menu('Settings', 'Open sidebar when hovering the left edge').click({ checked: true });
  const first = (await state()).sidebarHoverGeneration;
  await send(true, first);
  assert.equal((await state()).open, true);
  win().blurred = true;
  win().emit('blur');
  assert.equal((await state()).open, false);
  await send(true, first);
  assert.equal((await state()).open, false);
  win().blurred = false;
  win().emit('focus');
  const beforeMode = (await state()).sidebarHoverGeneration;
  menu('View', 'Immersive mode').click();
  await send(true, beforeMode);
  assert.equal((await state()).open, false);
  await send(true, (await state()).sidebarHoverGeneration);
  assert.equal((await state()).open, true);
  menu('View', 'Immersive mode').click();
});

test('dismissing a hovered Compact sidebar returns focus only if it held focus', async () => {
  const sidebar = fake.log.views[0];
  const tabbar = fake.log.views[2].webContents;
  await fake.handlers['sidebar:style']({ sender: sidebar.webContents }, 'compact');
  const generation = (await fake.handlers['accounts:get']()).sidebarHoverGeneration;
  const send = (open) => fake.handlers['sidebar:set']({ sender: sidebar.webContents }, open, generation);
  await send(true);
  sidebar.webContents.focus();
  await send(false);
  assert.equal(fake.log.focused, site().webContents);
  await send(true);
  tabbar.focus();
  await send(false);
  assert.equal(fake.log.focused, tabbar);
});

test('reduced motion removes the hidden Edge view immediately', windowsOnly, async () => {
  const sidebar = fake.log.views[0];
  await fake.handlers['sidebar:style']({ sender: sidebar.webContents }, 'edge');
  fake.log.reducedMotion = true;
  await setSidebar(true);
  await setSidebar(false);
  assert.equal(sidebar.visible, false);
  fake.log.reducedMotion = false;
});
