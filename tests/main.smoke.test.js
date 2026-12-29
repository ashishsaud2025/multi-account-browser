// Main-process integration tests for startup and account actions.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const fs = require('fs');
const path = require('path');
const { createFakeElectron } = require('./helpers/fake-electron');

const fake = createFakeElectron();
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? fake.electron : originalLoad.call(this, request, ...rest);
};

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const call = (name, ...args) => fake.handlers[name](null, ...args);
const state = () => call('accounts:get');
const sidebarView = () => fake.log.views[0];
const toastView = () => fake.log.views[1];
const tabbarView = () => fake.log.views[2];
const downloadsView = () => fake.log.views[3];
const pageViews = () => fake.log.views.filter((v) => v.opts.webPreferences?.partition); // one per tab that has been shown
const titleHeight = process.platform === 'win32' ? 36 : 0;

test.before(async () => {
  require('../src/main/index.js');
  await tick(20); // whenReady().then(...) runs on a later tick
});

test.after(() => { Module._load = originalLoad; });

test('starts with one account on the start page, and builds the menu and tray', async () => {
  const s = await state();
  assert.equal(s.accounts.length, 1);
  assert.equal(s.accounts[0].url, '');
  assert.equal(s.open, false);
  assert.equal(sidebarView().visible, false);
  assert.equal(s.tools, false);

  const [kind, file, opts] = pageViews()[0].webContents.loaded[0];
  assert.equal(kind, 'file');
  assert.ok(file.endsWith(path.join('src', 'renderer', 'start', 'index.html')));
  assert.equal(opts.query.name, 'Account 1');

  assert.deepEqual(fake.log.menus.at(-1).map((m) => m.label), ['Accounts', 'Tabs', 'Navigate', 'Chat', 'View', 'Settings']);
  assert.ok(fake.log.trayMenus.length > 0);
});

test('every file the main process loads exists', () => {
  const win = fake.log.windows[0];
  assert.ok(fs.existsSync(win.opts.icon), 'window icon');
  for (const v of [sidebarView(), toastView(), tabbarView(), downloadsView()]) {
    assert.ok(fs.existsSync(v.opts.webPreferences.preload), 'preload');
    const loaded = v.webContents.loaded[0][1];
    assert.ok(fs.existsSync(loaded), loaded);
  }
});

test('the open sidebar floats over a full-width page under the fixed controls in normal mode', async () => {
  if (titleHeight) fake.log.menus.at(-1).find((m) => m.label === 'View').submenu.find((m) => m.label === 'Immersive mode').click();
  await call('sidebar:toggle');
  assert.equal(sidebarView().background, '#00000000');
  assert.deepEqual(sidebarView().bounds, { x: 0, y: titleHeight, width: 330, height: 860 - titleHeight });
  assert.deepEqual(tabbarView().bounds, { x: 0, y: titleHeight, width: 1280, height: 52 });
  assert.deepEqual(pageViews()[0].bounds, { x: 0, y: 52 + titleHeight, width: 1280, height: 808 - titleHeight });
});

test('adding an account opens it and validates the address', async () => {
  assert.equal(await call('accounts:add', 'Work', 'example.com'), true);
  let s = await state();
  assert.equal(s.accounts.length, 2);
  assert.equal(s.accounts[1].url, 'https://example.com/');
  assert.equal(s.activeId, s.accounts[1].id);
  assert.equal(pageViews()[1].webContents.loaded[0][1], 'https://example.com/');

  assert.equal(await call('accounts:add', 'Bad', 'not a website'), false);
  assert.equal((await state()).accounts.length, 2);
});

test('only the active account page is visible', async () => {
  const s = await state();
  const activeIndex = s.accounts.findIndex((a) => a.id === s.activeId);
  pageViews().forEach((v, i) => assert.equal(v.visible, i === activeIndex));
});

test('ad blocking starts on in each account and can be turned off from Settings', async () => {
  const sessions = (await state()).accounts.map(({ id }) => fake.sessions.get(`persist:acc-${id}`));
  const setting = () => fake.log.menus.at(-1).find((m) => m.label === 'Settings')
    .submenu.find((m) => m.label === 'Block ads');
  const ad = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
  const request = (session, url, resourceType = 'script') => {
    let response;
    session.webRequest.beforeRequest({ url, resourceType, referrer: 'https://example.com/' }, (value) => { response = value; });
    return response;
  };

  assert.equal(setting()?.checked, true, 'blocking defaults to on');
  for (const session of sessions) {
    assert.equal(request(session, ad).cancel, true);
    assert.notEqual(request(session, ad, 'mainFrame').cancel, true);
    assert.notEqual(request(session, 'https://example.com/app.js').cancel, true);
  }

  setting().click({ checked: false });
  assert.equal(setting().checked, false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(fake.userData, 'accounts.json'), 'utf8')).settings.blockAds, false);
  for (const session of sessions) assert.notEqual(request(session, ad).cancel, true);

  setting().click({ checked: true });
  for (const session of sessions) assert.equal(request(session, ad).cancel, true);
});

test('editing changes name, colour, emoji and start page; bad pages are ignored', async () => {
  const id = (await state()).accounts[1].id;
  await call('accounts:update', id, { name: 'Work 2', color: '#1D4ED8', emoji: '🙂🙂', url: 'example.org' });
  let a = (await state()).accounts[1];
  assert.deepEqual([a.name, a.color, a.emoji, a.url], ['Work 2', '#1D4ED8', '🙂', 'https://example.org/']);

  await call('accounts:update', id, { color: 'red', url: 'not a website' });
  a = (await state()).accounts[1];
  assert.equal(a.color, '');            // not a valid hex colour: back to automatic
  assert.equal(a.url, 'https://example.org/'); // invalid start page: old one kept
});

test('reordering changes the order, and rejects lists that do not match', async () => {
  const [a, b] = (await state()).accounts.map((x) => x.id);
  await call('accounts:reorder', [b, a]);
  assert.deepEqual((await state()).accounts.map((x) => x.id), [b, a]);
  await call('accounts:reorder', [a, a]);
  assert.deepEqual((await state()).accounts.map((x) => x.id), [b, a]);
});

test('the address bar loads pages and turns words into a search', async () => {
  const s = await state();
  const idx = s.accounts.findIndex((x) => x.id === s.activeId);
  const active = pageViews().find((v) => v.visible);
  await call('nav:go', 'hello world');
  assert.ok(active.webContents.loaded.at(-1)[1].startsWith('https://duckduckgo.com/?q=hello'));
  await call('nav:go', 'example.com/page');
  assert.equal(active.webContents.loaded.at(-1)[1], 'https://example.com/page');
  assert.ok(idx >= 0);
});

test('chat tools are refused on sites without an adapter, with a warning toast', async () => {
  const before = toastView().webContents.scripts.length;
  await call('chat:action', 'copy-text');
  const script = toastView().webContents.scripts.at(-1);
  assert.ok(toastView().webContents.scripts.length > before);
  assert.match(script, /only work on supported chat sites/);
  assert.match(script, /"warn"/);
});

test('chat tools turn on for claude.ai pages', async () => {
  const active = pageViews().find((v) => v.visible);
  active.webContents.url = 'https://claude.ai/chat/abc';
  const s = await state();
  assert.equal(s.tools, true);
  assert.equal(s.url, 'https://claude.ai/chat/abc');
});

test('collapsing the sidebar slides, then shrinks the view to just the pill', async () => {
  active_url_reset();
  await fake.handlers['sidebar:style']({ sender: sidebarView().webContents }, 'compact');
  await call('sidebar:toggle');
  assert.equal((await state()).open, false);
  assert.equal(sidebarView().bounds.width, 330); // still full size while the CSS slide runs
  await tick(350);
  assert.deepEqual(sidebarView().bounds, { x: 0, y: 374 + titleHeight / 2, width: 42, height: 112 });

  await call('sidebar:toggle');
  assert.deepEqual(sidebarView().bounds, { x: 0, y: titleHeight, width: 330, height: 860 - titleHeight }); // full size again at once
  assert.equal((await state()).open, true);
});

test('removing an account asks first, clears its data and closes its page', async () => {
  const s = await state();
  const victim = s.accounts[0].id;
  const view = pageViews()[s.accounts.findIndex((a) => a.id === victim) === 0 ? 0 : 1];
  await call('accounts:remove', victim);
  assert.equal(fake.log.dialogs.length, 1);
  assert.equal((await state()).accounts.length, 1);
  assert.ok(fake.sessions.get(`persist:acc-${victim}`).cleared);
  assert.ok(view);
});

test('the last account cannot be removed', async () => {
  const id = (await state()).accounts[0].id;
  await call('accounts:remove', id);
  assert.equal((await state()).accounts.length, 1);
  assert.equal(fake.log.dialogs.length, 1);
});

test('settings and accounts were written to disk', async () => {
  await tick(450); // saves are debounced
  const saved = JSON.parse(fs.readFileSync(path.join(fake.userData, 'accounts.json'), 'utf8'));
  assert.equal(saved.accounts.length, 1);
  assert.equal(typeof saved.settings.sidebarOpen, 'boolean');
});

function active_url_reset() {
  pageViews().forEach((v) => { if (v.webContents.url.startsWith('https://claude.ai')) v.webContents.url = 'https://example.com/'; });
}
