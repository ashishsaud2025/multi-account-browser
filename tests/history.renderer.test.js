const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '../src/renderer/history');
const earlier = new Date();
earlier.setDate(earlier.getDate() - 1);
const items = [
  { kind: 'visit', key: 'one', url: 'https://example.org/manual', title: 'Reference Document', visitedAt: Date.now() },
  { kind: 'search', key: 'two', url: 'https://www.google.com/search?q=old+query', title: 'Old query', visitedAt: +earlier },
];
const ranges = [{ id: 'hour', label: 'Past hour', ms: 3600000 }, { id: 'all', label: 'All time', ms: null }];

async function page(t, entries = items, overrides = {}) {
  const file = path.join(dir, 'index.html');
  assert.ok(fs.existsSync(file), 'history renderer exists');
  const { window } = new JSDOM(fs.readFileSync(file, 'utf8'), { runScripts: 'outside-only' });
  t.after(() => window.close());
  // jsdom doesn't implement the native dialog's top layer or focus handling.
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const calls = [];
  const state = { account: { name: 'Work Test', badge: '#0037B0' }, ranges, entries };
  let showClear;
  window.historyApi = {
    get: async () => state,
    close: () => calls.push(['close']),
    open: (...args) => calls.push(['open', ...args]),
    remove: async (...args) => { calls.push(['remove', ...args]); return { ...state, entries: entries.filter((e) => e.key !== args[1]) }; },
    clear: async (range) => { calls.push(['clear', range]); return { ...state, entries: [] }; },
    onShowClear: (fn) => { showClear = fn; },
    ...overrides,
  };
  for (const script of window.document.scripts) window.eval(fs.readFileSync(path.join(dir, script.getAttribute('src')), 'utf8'));
  await new Promise(setImmediate);
  return { window, $: (selector) => window.document.querySelector(selector), calls, showClear: () => showClear() };
}

test('history groups by local day, filters displayed URLs, and opens or removes individual rows', async (t) => {
  const ui = await page(t);
  assert.match(ui.$('#groups').textContent, /Today/);
  assert.match(ui.$('#groups').textContent, /Yesterday/);
  const input = ui.$('#historySearch');
  const filter = (text) => { input.value = text; input.dispatchEvent(new ui.window.Event('input')); };
  filter('https://');
  assert.match(ui.$('#empty').textContent, /No matching/);
  assert.equal(ui.$('#empty').hidden, false);
  filter('https://example.org/manual');
  assert.match(ui.$('#groups').textContent, /Reference Document/);
  filter('example.org/MANUAL');
  assert.match(ui.$('#groups').textContent, /Reference Document/);
  assert.doesNotMatch(ui.$('#groups').textContent, /Old query/);
  ui.$('.open-entry').click();
  ui.$('.remove-entry').click();
  await new Promise(setImmediate);
  assert.deepEqual(ui.calls, [['open', 'visit', 'one'], ['remove', 'visit', 'one']]);
  assert.match(ui.$('#empty').textContent, /No matching/);
  filter('');
  assert.match(ui.$('#groups').textContent, /Old query/);
});

test('clear dialog defaults to the past hour and sends only a confirmed history range', async (t) => {
  const ui = await page(t);
  const click = (selector) => ui.$(selector).click();
  ui.showClear();
  assert.equal(ui.$('#duration').value, 'hour');
  assert.equal(ui.$('#clearDialog input[type=checkbox]').checked, true);
  assert.match(ui.$('#clearCount').textContent, /1 saved entry/);
  ui.window.document.dispatchEvent(new ui.window.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(ui.$('#clearDialog').open, false);
  assert.deepEqual(ui.calls, []);
  click('#showClear');
  ui.$('#duration').value = 'all';
  ui.$('#duration').dispatchEvent(new ui.window.Event('change'));
  click('#clearHistoryOption');
  assert.equal(ui.$('#confirmClear').disabled, true);
  click('#clearHistoryOption');
  click('#confirmClear');
  await new Promise(setImmediate);
  assert.deepEqual(ui.calls, [['clear', 'all']]);
  assert.match(ui.$('#empty').textContent, /No browsing history/);
});

test('the clear dialog stays open after a partial failure and shows the remaining entry', async (t) => {
  const ui = await page(t, items, {
    clear: async () => ({ account: { name: 'Work Test', badge: '#0037B0' }, ranges, entries: [items[0]], clearError: 'Some entries were cleared. Try again.' }),
  });
  ui.showClear();
  ui.$('#duration').value = 'all';
  ui.$('#duration').dispatchEvent(new ui.window.Event('change'));
  ui.$('#confirmClear').click();
  await new Promise(setImmediate);
  assert.equal(ui.$('#clearDialog').open, true);
  assert.match(ui.$('#clearError').textContent, /Try again/);
  assert.match(ui.$('#clearCount').textContent, /1 saved entry/);
  assert.equal(ui.$('#confirmClear').disabled, false);
});
