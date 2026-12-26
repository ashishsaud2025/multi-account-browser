const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { createFakeElectron } = require('./helpers/fake-electron');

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
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(predicate, note) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await pause(12);
  }
  assert.fail(note);
}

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
  await fake.handlers['sidebar:set'](null, false);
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
  assert.ok(sidebar.visible);
  assert.equal(sidebar.bounds.width, 42, 'normal mode restores its collapsed handle');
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
