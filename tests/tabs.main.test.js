// Main-process integration tests for tabs.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const { createFakeElectron } = require('./helpers/fake-electron');

const fake = createFakeElectron();
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? fake.electron : originalLoad.call(this, request, ...rest);
};

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const call = (name, ...args) => fake.handlers[name](null, ...args);
const tabbar = () => fake.log.views[2];
const pages = () => fake.log.views.slice(4).filter((v) => v.opts.webPreferences.partition);
const visible = () => pages().filter((v) => v.visible && !v.webContents.destroyed); // closed pages stay in the log
const tabsState = () => call('tabs:get');
const lastPushed = () => tabbar().webContents.sent.filter((s) => s[0] === 'tabs-state').at(-1)[1];
const menuItem = (menu, label) => fake.log.menus.at(-1).find((m) => m.label === menu).submenu.find((i) => i.label === label);
const lastToast = () => fake.log.views[1].webContents.scripts.at(-1) || '';
const promptWindow = () => fake.log.views.filter((v) => v.opts.webPreferences.preload?.endsWith('new-tab.js')).at(-1);
const answerPrompt = (action, ...args) => fake.handlers[`tabs:prompt-${action}`]?.({ sender: promptWindow().webContents }, ...args);

test.before(async () => {
  require('../src/main/index.js');
  await tick(20);
});
test.after(() => { Module._load = originalLoad; });

test('the tab strip is ready at startup and Windows starts with it hidden', async () => {
  const topHover = process.platform === 'win32';
  assert.equal(tabbar().bounds.height, 52);
  assert.equal(tabbar().visible, !topHover);
  assert.equal(pages()[0].bounds.y, topHover ? 0 : 52);
  const s = await tabsState();
  assert.equal(s.tabs.length, 1);
  assert.equal(s.activeTab, s.tabs[0].id);
  assert.equal(s.tabs[0].title, 'New tab');
});

test('a new tab opens next to the current one and becomes the visible one', async () => {
  const first = (await tabsState()).tabs[0].id;
  await call('tabs:new');
  assert.equal((await tabsState()).tabs.length, 1, 'waits for the prompt before opening a tab');
  assert.equal(fake.log.windows[0].children.at(-1), promptWindow());
  assert.deepEqual(promptWindow().bounds, { x: 0, y: 0, width: 1280, height: 860 });
  assert.equal((await answerPrompt('get')).account.name, 'Account 1');
  await answerPrompt('submit', '  example.com/docs  ');
  const s = await tabsState();
  assert.equal(s.tabs.length, 2);
  assert.notEqual(s.activeTab, first);
  assert.equal(pages().length, 2);
  assert.equal(visible().length, 1);
  assert.equal(visible()[0], pages()[1]);
  assert.equal(visible()[0].webContents.getURL(), 'https://example.com/docs');
  assert.equal(lastPushed().tabs.length, 2); // the strip was told
});

test('switching tabs shows the right page and survives unknown ids', async () => {
  const [a, b] = (await tabsState()).tabs.map((t) => t.id);
  await call('tabs:switch', a);
  assert.equal(visible()[0], pages()[0]);
  await call('tabs:switch', 'nope');
  assert.equal((await tabsState()).activeTab, a);
  await call('tabs:switch', b);
});

test('titles and addresses follow the page, and the start page is saved as empty', async () => {
  const wc = visible()[0].webContents;
  wc.url = 'https://example.com/docs';
  wc.title = 'Example Docs';
  wc.emit('page-title-updated');
  await tick(150);
  assert.equal(lastPushed().tabs[1].title, 'Example Docs');
  assert.equal((await call('accounts:get')).accounts[0].tabs[1].url, 'https://example.com/docs');

  wc.url = 'file:///app/src/renderer/start/index.html';
  wc.emit('did-navigate');
  assert.equal((await call('accounts:get')).accounts[0].tabs[1].url, '');
});

test('the tab strip shows a loading state while a page loads', async () => {
  const wc = visible()[0].webContents;
  wc.emit('did-start-loading');
  await tick(150);
  assert.equal(lastPushed().tabs[1].loading, true);
  wc.emit('did-stop-loading');
  await tick(150);
  assert.equal(lastPushed().tabs[1].loading, false);
});

test('links open tabs: foreground and background, but popups and odd schemes are handled apart', async () => {
  const wc = visible()[0].webContents;
  const before = (await tabsState()).tabs.length;

  assert.equal(wc.openHandler({ url: 'https://a.example/', disposition: 'foreground-tab' }).action, 'deny');
  let s = await tabsState();
  assert.equal(s.tabs.length, before + 1);
  assert.equal(s.tabs.find((t) => t.id === s.activeTab).url, 'https://a.example/');

  const keep = s.activeTab;
  const handler = visible()[0].webContents.openHandler;
  handler({ url: 'https://b.example/', disposition: 'background-tab' });
  s = await tabsState();
  assert.equal(s.tabs.length, before + 2);
  assert.equal(s.activeTab, keep); // stayed on the current tab
  assert.equal(visible().length, 1);

  assert.equal(handler({ url: 'https://login.example/', disposition: 'new-window' }).action, 'allow');
  assert.equal(handler({ url: 'javascript:alert(1)', disposition: 'foreground-tab' }).action, 'deny');
  assert.equal((await tabsState()).tabs.length, before + 2);
});

test('the menu has Tabs shortcuts that work', async () => {
  const labels = fake.log.menus.at(-1).find((m) => m.label === 'Tabs').submenu.filter((i) => i.label).map((i) => [i.label, i.accelerator]);
  assert.deepEqual(labels, [
    ['New tab', 'CmdOrCtrl+T'], ['Close tab', 'CmdOrCtrl+W'], ['Next tab', 'Ctrl+Tab'], ['Previous tab', 'Ctrl+Shift+Tab'],
  ]);
  const start = (await tabsState()).activeTab;
  menuItem('Tabs', 'Next tab').click();
  const next = (await tabsState()).activeTab;
  assert.notEqual(next, start);
  menuItem('Tabs', 'Previous tab').click();
  assert.equal((await tabsState()).activeTab, start);
});

test('zoom applies to every tab in the account', async () => {
  menuItem('View', 'Zoom in').click();
  const zooms = pages().map((v) => v.webContents.zoom);
  assert.ok(zooms.length >= 3);
  assert.ok(zooms.every((z) => Math.abs(z - 1.1) < 0.001), JSON.stringify(zooms));
  menuItem('View', 'Reset zoom').click();
});

test('closing a tab removes its page; the active one hands over to a neighbour', async () => {
  const s = await tabsState();
  const n = s.tabs.length;
  const closing = s.activeTab;
  const idx = s.tabs.findIndex((t) => t.id === closing);
  const view = pages()[idx];
  await call('tabs:close', closing);
  const after = await tabsState();
  assert.equal(after.tabs.length, n - 1);
  assert.ok(!after.tabs.some((t) => t.id === closing));
  assert.equal(view.webContents.destroyed, true);
  assert.ok(after.tabs.some((t) => t.id === after.activeTab));
  assert.equal(visible().length, 1);
});

test('the last tab is never closed: it goes back to the start page', async () => {
  while ((await tabsState()).tabs.length > 1) await call('tabs:close', (await tabsState()).activeTab);
  const only = (await tabsState()).tabs[0];
  const view = visible()[0];
  const loads = view.webContents.loaded.length;
  await call('tabs:close', only.id);
  const s = await tabsState();
  assert.equal(s.tabs.length, 1);
  assert.equal(s.tabs[0].id, only.id);
  assert.equal(view.webContents.loaded.length, loads + 1);
  assert.equal(view.webContents.loaded.at(-1)[0], 'file');
});

test('reload on the error page retries the address that failed', async () => {
  const wc = visible()[0].webContents;
  wc.emit('did-fail-load', -105, 'ERR_NAME_NOT_RESOLVED', 'https://down.example/', true);
  assert.equal(wc.loaded.at(-1)[0], 'file');
  assert.equal(wc.loaded.at(-1)[2].query.url, 'https://down.example/');
  wc.url = 'file:///app/src/renderer/error/index.html';
  await call('nav:action', 'reload');
  assert.deepEqual(wc.loaded.at(-1), ['url', 'https://down.example/']);
});

test('Ctrl+T prompts and searches Google for text that is not an address', async () => {
  menuItem('Tabs', 'New tab').click();
  await answerPrompt('submit', '  two words & more  ');
  assert.equal(visible()[0].webContents.getURL(), 'https://www.google.com/search?q=two+words+%26+more');
  await call('tabs:close', (await tabsState()).activeTab);
});

test('cancelling the prompt does not open a tab', async () => {
  const before = await tabsState();
  await call('tabs:new');
  const prompt = promptWindow();
  await call('tabs:new');
  assert.equal(promptWindow(), prompt, 'only one prompt opens');
  await answerPrompt('submit', '  ');
  assert.equal(prompt.webContents.isDestroyed(), false, 'blank text leaves the prompt open');
  await fake.handlers['tabs:prompt-submit']({ sender: tabbar().webContents }, 'example.com');
  assert.equal(prompt.webContents.isDestroyed(), false, 'only the prompt can submit');
  assert.equal(await fake.handlers['tabs:prompt-get']({ sender: tabbar().webContents }), undefined);
  const win = fake.log.windows[0];
  const getContentSize = win.getContentSize;
  win.getContentSize = () => [760, 510];
  win.emit('resize');
  assert.deepEqual(prompt.bounds, { x: 0, y: 0, width: 760, height: 510 });
  win.getContentSize = getContentSize;
  win.emit('resize');
  await answerPrompt('cancel');
  assert.equal(prompt.webContents.isDestroyed(), true);
  assert.ok(!win.children.includes(prompt));
  assert.deepEqual(await tabsState(), before);
});

test('there is a limit on tabs per account, with a warning', async () => {
  const wc = visible()[0].webContents;
  for (let i = 0; i < 29; i += 1) {
    wc.openHandler({ url: 'https://example.com/', disposition: 'background-tab' });
  }
  const previousPrompt = promptWindow();
  await call('tabs:new');
  assert.equal(promptWindow(), previousPrompt, 'does not prompt if the account is full');
  const s = await tabsState();
  assert.equal(s.tabs.length, 30);
  assert.match(lastToast(), /up to 30 tabs/);
  assert.equal(lastPushed().maxTabs, 30);
});

test('each account has its own tabs, and removing an account closes all of them', async () => {
  assert.equal(await call('accounts:add', 'Second', 'example.org'), true);
  const s = await call('accounts:get');
  const first = s.accounts[0];
  const second = s.accounts[1];
  assert.equal(second.tabs.length, 1);
  assert.equal(first.tabs.length, 30);
  assert.equal(lastPushed().account.name, 'Second');

  const firstViews = pages().filter((v) => v.opts.webPreferences.partition === `persist:acc-${first.id}`);
  await call('accounts:remove', first.id); // the fake dialog answers "Remove"
  const left = await call('accounts:get');
  assert.equal(left.accounts.length, 1);
  assert.equal(left.activeId, second.id);
  assert.ok(firstViews.length > 0 && firstViews.every((v) => v.webContents.destroyed));
});

test('switching accounts from the tray dismisses a pending new tab prompt', async () => {
  assert.equal(await call('accounts:add', 'Third', ''), true);
  const before = (await call('accounts:get')).accounts;
  await call('tabs:new');
  const prompt = promptWindow();
  fake.log.trayMenus.at(-1).find((item) => item.label === 'Second').click();
  assert.equal((await tabsState()).account.name, 'Second');
  assert.equal(prompt.webContents.isDestroyed(), true);
  await answerPrompt('submit', 'example.com');
  assert.deepEqual((await call('accounts:get')).accounts, before);
});

test('quick actions open Home and the Claude adapter in new tabs', async () => {
  assert.equal(await call('accounts:add', 'Work Claude', 'claude.ai'), true);
  await call('tabs:new');
  assert.equal((await answerPrompt('get')).quickActions?.claude, true);
  assert.equal((await answerPrompt('action', 'home')).ok, true);
  assert.equal(visible()[0].webContents.getURL(), 'https://claude.ai/');
  await call('tabs:new');
  assert.equal((await answerPrompt('action', 'claude', { text: 'example.com' })).ok, true);
  assert.equal(visible()[0].webContents.getURL(), 'https://claude.ai/new');
  assert.equal((await tabsState()).tabs.length, 3);
});

test('quick action opens typed text in the chosen account without switching on a full target', async () => {
  const origin = (await tabsState()).account;
  const target = (await call('accounts:get')).accounts.find((a) => a.name === 'Third');
  await call('tabs:new');
  assert.equal((await answerPrompt('action', 'other-account', { accountId: target.id, text: 'example.net/docs' }))?.ok, true);
  assert.equal((await tabsState()).account.id, target.id);
  assert.equal(visible()[0].webContents.getURL(), 'https://example.net/docs');
  const handler = visible()[0].webContents.openHandler;
  for (let i = 0; i < 28; i += 1) handler({ url: 'https://example.net/', disposition: 'background-tab' });
  await call('accounts:switch', origin.id);
  await call('tabs:new');
  assert.equal((await answerPrompt('action', 'other-account', { accountId: target.id, text: 'keep this draft' })).ok, false);
  assert.equal((await tabsState()).account.id, origin.id);
  assert.equal(promptWindow().webContents.isDestroyed(), false);
  await answerPrompt('cancel');
});

test('the palette suggests successful visits from the active account only', async () => {
  const origin = (await tabsState()).account;
  const wc = visible()[0].webContents;
  wc.url = 'https://example.org/reference';
  wc.title = 'Reference Manual';
  wc.emit('did-navigate', wc.url, 200);
  wc.url = 'https://example.org/failure';
  wc.title = 'Reference Error';
  wc.emit('did-navigate', wc.url, 404);
  await call('tabs:new');
  assert.deepEqual((await answerPrompt('history', 'reference'))?.urls.map(({ title }) => title), ['Reference Manual']);
  assert.equal(await fake.handlers['tabs:prompt-history']({ sender: tabbar().webContents }, ''), undefined);
  await answerPrompt('cancel');
  await call('accounts:add', 'Fresh History', '');
  await call('tabs:new');
  assert.deepEqual((await answerPrompt('history', 'reference')).urls, []);
  await answerPrompt('cancel');
  await call('accounts:switch', origin.id);
});

test('the palette remembers only submitted Google searches in their destination account', async () => {
  const origin = (await tabsState()).account;
  const target = (await call('accounts:get')).accounts.find((a) => a.name === 'Fresh History');
  await call('tabs:new');
  await answerPrompt('history', 'draft never submitted');
  await answerPrompt('submit', 'example.edu');
  await call('tabs:new');
  assert.deepEqual((await answerPrompt('history', 'draft never submitted')).searches, []);
  assert.deepEqual((await answerPrompt('history', 'example.edu')).searches, []);
  await answerPrompt('action', 'other-account', { accountId: target.id, text: 'private search terms' });
  await call('tabs:new');
  assert.equal((await answerPrompt('history', 'private')).searches[0].query, 'private search terms');
  await answerPrompt('search', 'example.edu');
  assert.equal(visible()[0].webContents.getURL(), 'https://www.google.com/search?q=example.edu');
  await call('accounts:switch', origin.id);
  await call('tabs:new');
  assert.deepEqual((await answerPrompt('history', 'private search terms')).searches, []);
  await answerPrompt('cancel');
});

test('Google autocomplete is off by default and settings changes reach the open palette', async () => {
  await call('tabs:new');
  assert.equal((await answerPrompt('get')).googleSuggestions, false);
  assert.deepEqual(await answerPrompt('suggest', 'never sent'), []);
  assert.equal(menuItem('Settings', 'Live Google suggestions').checked, false);
  menuItem('Settings', 'Live Google suggestions').click({ checked: true });
  assert.equal((await answerPrompt('get')).googleSuggestions, true);
  assert.deepEqual(await answerPrompt('suggest', 'https://example.org'), []);
  menuItem('Settings', 'Live Google suggestions').click({ checked: false });
  const states = promptWindow().webContents.sent.filter(([channel]) => channel === 'tabs:prompt-suggestions-setting');
  assert.deepEqual(states, [['tabs:prompt-suggestions-setting', true], ['tabs:prompt-suggestions-setting', false]]);
  await answerPrompt('cancel');
});

test('browser shortcuts dismiss the palette before handing off focus or navigating', async () => {
  for (const [menu, label] of [['Navigate', 'Go to address…'], ['Accounts', 'Find account…'], ['Navigate', 'Home'], ['Tabs', 'Close tab']]) {
    const before = (await tabsState()).tabs.length;
    await call('tabs:new');
    const prompt = promptWindow();
    menuItem(menu, label).click();
    assert.equal(prompt.webContents.isDestroyed(), true, label);
    assert.equal((await tabsState()).tabs.length, before, `${label} keeps existing tabs`);
  }
});

test('a deleting account cannot receive a new tab while its session is being cleared', async () => {
  const origin = (await tabsState()).account;
  await call('accounts:add', 'Pending deletion', '');
  const target = (await tabsState()).account;
  await call('accounts:switch', origin.id);
  await call('tabs:new');
  const session = fake.sessions.get(`persist:acc-${target.id}`);
  let finish;
  session.clearStorageData = () => new Promise((resolve) => { finish = resolve; });
  const deleting = call('accounts:remove', target.id);
  await tick();
  try {
    assert.equal(typeof finish, 'function');
    assert.equal((await answerPrompt('action', 'other-account', { accountId: target.id, text: 'example.com' }))?.ok, false);
    await call('accounts:switch', target.id);
    assert.equal((await tabsState()).account.id, origin.id);
    assert.ok(!pages().some((p) => p.opts.webPreferences.partition === `persist:acc-${target.id}` && !p.webContents.isDestroyed()));
    await answerPrompt('cancel');
  } finally {
    finish?.();
    await deleting;
  }
});

test('the page context menu opens a link beside its source tab in the same account', async () => {
  await call('accounts:add', 'Context menu', 'https://example.com/');
  const source = visible()[0];
  source.webContents.emit('did-navigate', 'https://example.com/', 200);
  const before = await tabsState();
  const url = 'https://example.org/article';
  source.webContents.emit('context-menu', { linkURL: url, editFlags: {} });
  const popup = fake.log.popup;
  assert.ok(popup, 'right-click opens a menu');
  popup.menu.find((item) => item.label === 'Open link in new tab').click();

  const after = await tabsState();
  assert.equal(after.account.id, before.account.id);
  assert.equal(after.activeTab, before.activeTab);
  assert.deepEqual(after.tabs.map((tab) => tab.url), ['https://example.com/', url]);
  const destination = pages().find((page) => page.webContents.getURL() === url);
  assert.equal(destination.opts.webPreferences.partition, source.opts.webPreferences.partition);
});

test('the page context menu can copy a link without offering to open a non-web address', async () => {
  await call('nav:go', 'https://example.com/');
  const wc = visible()[0].webContents;
  const original = fake.electron.clipboard.writeText;
  let copied;
  fake.electron.clipboard.writeText = (text) => { copied = text; };
  try {
    wc.emit('context-menu', { linkURL: 'mailto:person@example.org', editFlags: {} });
    const menu = fake.log.popup.menu;
    assert.equal(menu.some((item) => item.label === 'Open link in new tab'), false);
    menu.find((item) => item.label === 'Copy link address').click();
    assert.equal(copied, 'mailto:person@example.org');
  } finally {
    fake.electron.clipboard.writeText = original;
  }
});

test('the page context menu offers editing commands based on the clicked field', async () => {
  await call('nav:go', 'https://example.com/');
  const wc = visible()[0].webContents;
  const commands = [];
  wc.copy = () => commands.push('copy');
  wc.paste = () => commands.push('paste');

  wc.emit('context-menu', { selectionText: 'Selected text', editFlags: { canCopy: true } });
  assert.deepEqual(fake.log.popup.menu.map((item) => item.label), ['Copy']);
  fake.log.popup.menu[0].click();

  wc.emit('context-menu', { isEditable: true, editFlags: { canPaste: true } });
  const menu = fake.log.popup.menu;
  assert.deepEqual(menu.map(({ label, enabled }) => [label, enabled]), [['Cut', false], ['Copy', false], ['Paste', true]]);
  menu.find((item) => item.label === 'Paste').click();
  assert.deepEqual(commands, ['copy', 'paste']);
});

test('the page context menu ignores hidden tabs and the local start page', async () => {
  await call('nav:go', 'https://example.com/');
  const shown = visible()[0].webContents;
  const url = 'https://example.org/background';
  shown.openHandler({ url, disposition: 'background-tab' });
  const hidden = pages().find((page) => !page.visible && page.webContents.getURL() === url);
  const previousPopup = fake.log.popup;
  const params = { linkURL: 'https://example.org/', editFlags: {} };
  hidden.webContents.emit('context-menu', params);
  assert.equal(fake.log.popup, previousPopup);

  await call('accounts:add', 'Local start page', '');
  assert.notEqual(visible()[0].webContents, shown);
  visible()[0].webContents.emit('context-menu', params);
  assert.equal(fake.log.popup, previousPopup);
});
