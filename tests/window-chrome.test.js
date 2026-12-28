const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { createFakeElectron } = require('./helpers/fake-electron');

const fake = createFakeElectron();
const windowsOnly = { skip: process.platform !== 'win32' };
test.before(async () => {
  const load = Module._load;
  Module._load = function (request, ...args) { return request === 'electron' ? fake.electron : load.call(this, request, ...args); };
  try { require('../src/main/index.js'); } finally { Module._load = load; }
  await new Promise(setImmediate);
});

const win = () => fake.log.windows[0];
const chrome = () => fake.log.views.find((v) => v.opts.webPreferences?.preload?.endsWith('window-chrome.js'));
const site = () => fake.log.views.find((v) => v.opts.webPreferences?.partition);
const send = (event, ...args) => fake.handlers[`chrome:${event}`]?.({ sender: chrome()?.webContents }, ...args);

test('custom window controls reserve space and use the window tray policy', windowsOnly, async () => {
  site().webContents.emit('before-input-event', { type: 'keyDown', key: 'F11' });
  assert.equal(win().opts.frame, false);
  assert.equal(chrome().bounds.height, 36);
  assert.equal(site().bounds.y, 88);
  assert.deepEqual((await send('get')).menus, ['Accounts', 'Tabs', 'Navigate', 'Chat', 'View', 'Settings']);
  await fake.handlers['chrome:action']({ sender: site().webContents }, 'close');
  assert.equal(win().isVisible(), true);
  await send('action', 'maximize-toggle');
  assert.equal(win().isMaximized(), true);
  assert.equal((await send('get')).maximized, true);
  await send('action', 'maximize-toggle');
  assert.equal(win().isMaximized(), false);
  await send('action', 'minimize');
  assert.equal(win().isMinimized(), true);
  win().restore();
  await send('action', 'close');
  assert.equal(win().isVisible(), false);
  assert.equal(win().isDestroyed(), false);
  win().show();
});

test('menu popup and window-local accelerators reach the same existing commands', windowsOnly, async () => {
  await send('menu', 'View', 40, 30);
  assert.ok(fake.log.popup?.menu.some((item) => item.label === 'History'));
  const history = () => win().children.find((v) => v.opts.webPreferences?.preload?.endsWith('history.js'));
  fake.log.popup.menu.find((item) => item.label === 'History').click();
  fake.log.popup?.options.callback();
  assert.ok(history());
  const prevented = history().webContents.emit('before-input-event', { type: 'keyDown', key: 'h', control: true });
  assert.equal(prevented, true);
  assert.equal(history(), undefined);
  assert.equal(site().webContents.emit('before-input-event', { type: 'keyDown', key: 'a', control: true }), false);
});
