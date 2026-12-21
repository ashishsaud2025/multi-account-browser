const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { createFakeElectron } = require('./helpers/fake-electron');

const fake = createFakeElectron();
const now = Date.now();
const visit = (slug, minutes) => ({ url: `https://example.org/${slug}`, title: slug, visitedAt: now - minutes * 60_000 });
const search = (query, minutes) => ({ query, searchedAt: now - minutes * 60_000 });
const seed = (file, data) => fs.writeFileSync(path.join(fake.userData, file), JSON.stringify(data));
seed('accounts.json', { activeId: 'a', settings: { sidebarOpen: false }, accounts: [
  { id: 'a', name: 'Work Test', url: '' }, { id: 'b', name: 'Personal Test', url: '' },
] });
seed('recent-urls.json', { a: [visit('fresh', 1), visit('older', 180)], b: [visit('private', 1)] });
seed('past-searches.json', { a: [search('fresh search', 1), search('older search', 180)], b: [search('private search', 1)] });

test.before(async () => {
  const load = Module._load;
  Module._load = function (request, ...args) { return request === 'electron' ? fake.electron : load.call(this, request, ...args); };
  try { require('../src/main/index.js'); } finally { Module._load = load; }
  await new Promise(setImmediate);
});

const win = () => fake.log.windows[0];
const press = (label) => fake.log.menus.at(-1).find((m) => m.label === 'View').submenu.find((m) => m.label === label);
const panel = () => win().children.find((v) => v.opts.webPreferences?.preload?.endsWith('history.js'));
const invoke = (name, sender, ...args) => fake.handlers[name]?.({ sender }, ...args);
const history = (name, ...args) => invoke(`history:${name}`, panel()?.webContents, ...args);
const tabs = () => invoke('tabs:get', undefined);
const titles = (state) => state.entries.map((e) => e.title);

test('Ctrl+H and the tab strip toggle History without creating a site tab', async () => {
  const item = press('History');
  assert.equal(item?.accelerator, 'CmdOrCtrl+H');
  item.click();
  assert.equal((await tabs()).tabs.length, 1);
  assert.equal((await tabs()).historyOpen, true);
  const titleHeight = process.platform === 'win32' ? 36 : 0;
  assert.deepEqual(panel().bounds, { x: 42, y: 52 + titleHeight, width: 1238, height: 808 - titleHeight });
  assert.equal((await history('get')).account.name, 'Work Test');
  assert.deepEqual(new Set(titles(await history('get'))), new Set(['fresh', 'fresh search', 'older', 'older search']));
  await invoke('history:toggle', fake.log.views[2].webContents);
  assert.equal(panel(), undefined);
  assert.equal((await tabs()).historyOpen, false);
});

test('only the current panel can remove or clear history, and a range preserves older rows', async () => {
  const item = press('Clear browsing data…');
  assert.equal(item.accelerator, 'CmdOrCtrl+Shift+Delete');
  item.click();
  await new Promise(setImmediate);
  const stale = panel().webContents;
  assert.ok(stale.sent.some(([event]) => event === 'history:show-clear'));
  assert.equal(await invoke('history:get', fake.log.views[2].webContents), undefined);
  assert.equal(await history('clear', '__proto__'), undefined);
  await invoke('accounts:switch', undefined, 'b');
  assert.equal(panel(), undefined);
  press('History').click();
  assert.equal(await invoke('history:clear', stale, 'all'), undefined);
  assert.deepEqual(new Set(titles(await history('get'))), new Set(['private', 'private search']));
  await invoke('accounts:switch', undefined, 'a');
  press('History').click();
  assert.deepEqual(titles(await history('clear', 'hour')), ['older', 'older search']);
  assert.deepEqual(titles(await history('remove', 'search', 'older search')), ['older']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(fake.userData, 'past-searches.json'))).a, undefined);
  await history('close');
});

test('a recorded destination opens in a normal tab, while arbitrary URLs and full accounts are rejected', async () => {
  press('History').click();
  const key = 'https://example.org/older';
  await history('open', 'visit', 'https://not-recorded.example/');
  assert.ok(panel());
  assert.equal((await tabs()).tabs.length, 1);
  await history('open', 'visit', key);
  assert.equal(panel(), undefined);
  assert.equal((await tabs()).tabs.length, 2);
  const wc = fake.log.views.filter((v) => v.visible && v.opts.webPreferences?.partition === 'persist:acc-a').at(-1).webContents;
  assert.equal(wc.loaded.at(-1)[1], key);
  for (let i = 0; i < 28; i++) wc.openHandler({ url: 'https://example.net/', disposition: 'background-tab' });
  press('History').click();
  await history('open', 'visit', key);
  assert.ok(panel());
  assert.equal((await tabs()).tabs.length, 30);
  await history('close');
});

test('clear reports a partial write failure and leaves the failed entries available to retry', async () => {
  await invoke('accounts:switch', undefined, 'b');
  press('History').click();
  const blocker = path.join(fake.userData, 'past-searches.json.tmp');
  fs.mkdirSync(blocker);
  try {
    const result = await history('clear', 'all');
    assert.match(result.clearError || '', /some entries were cleared/i);
    assert.deepEqual(titles(result), ['private search']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(fake.userData, 'recent-urls.json'))).b, undefined);
  } finally { fs.rmdirSync(blocker); }
  assert.deepEqual((await history('clear', 'all')).entries, []);
  await history('close');
});
