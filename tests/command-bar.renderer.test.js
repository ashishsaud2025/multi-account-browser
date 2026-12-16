const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '../src/renderer/new-tab');
async function palette(overrides = {}) {
  const events = [];
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  const { window } = dom;
  window.newTabApi = {
    get: async () => ({ account: { id: 'a', name: 'Work Test', badge: '#0037B0' } }),
    submit: (text) => events.push(['submit', text]),
    cancel: () => events.push(['cancel']),
    ...overrides,
  };
  for (const script of window.document.scripts) {
    window.eval(script.src ? fs.readFileSync(path.join(dir, script.getAttribute('src')), 'utf8') : script.textContent);
  }
  await new Promise(setImmediate);
  const input = window.document.querySelector('input');
  const key = (key, options) => input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
  return { window, document: window.document, input, key, events };
}

test('the command bar shows the real account and submits typed text, but not during IME composition', async (t) => {
  const ui = await palette();
  t.after(() => ui.window.close());
  assert.match(ui.document.body.textContent, /Work Test/);
  assert.equal(ui.document.activeElement, ui.input);
  ui.input.value = 'two words';
  ui.key('Enter', { isComposing: true });
  assert.deepEqual(ui.events, []);
  ui.key('Enter');
  assert.deepEqual(ui.events, [['submit', 'two words']]);
});

test('Escape and scrim clicks both cancel; a click in the card does not', async (t) => {
  const ui = await palette();
  t.after(() => ui.window.close());
  ui.document.querySelector('[role="dialog"]').click();
  assert.deepEqual(ui.events, []);
  const scrim = ui.document.querySelector('#scrim');
  const pointer = (target, kind) => target.dispatchEvent(new ui.window.MouseEvent(kind, { bubbles: true }));
  pointer(ui.input, 'pointerdown');
  pointer(scrim, 'pointerup');
  scrim.click();
  assert.deepEqual(ui.events, [], 'a gesture starting on the card keeps the draft');
  pointer(scrim, 'pointerdown');
  pointer(scrim, 'pointerup');
  scrim.click();
  ui.key('Escape');
  assert.deepEqual(ui.events, [['cancel'], ['cancel']]);
});

test('quick-action pills let you pick an account and Escape back to the unchanged draft', async (t) => {
  const requests = [];
  const ui = await palette({
    get: async () => ({ account: { id: 'a', name: 'Work Test', badge: '#0037B0' }, quickActions: {
      claude: true, otherAccounts: [{ id: 'b', name: 'Personal Test', badge: '#006591' }],
    } }),
    runAction: async (...args) => { requests.push(args); return { ok: false, message: 'Account is full' }; },
  });
  t.after(() => ui.window.close());
  assert.equal(ui.document.querySelector('#claudeAction')?.tabIndex, 0);
  const other = ui.document.querySelector('#otherAccount');
  ui.input.value = 'keep this draft';
  other.click();
  assert.equal(ui.document.activeElement.textContent.trim(), 'Personal Test');
  ui.document.activeElement.click();
  await new Promise(setImmediate);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [['other-account', { accountId: 'b', text: 'keep this draft' }]]);
  assert.match(ui.document.querySelector('#status').textContent, /Account is full/);
  ui.key('Escape');
  assert.equal(ui.document.querySelector('#chooser').hidden, true);
  assert.equal(ui.document.activeElement, other);
  assert.equal(ui.input.value, 'keep this draft');
  assert.deepEqual(ui.events, []);
});

test('recent URL results can be selected with the arrow keys and opened with Enter', async (t) => {
  const ui = await palette({ history: async (q) => ({ urls: q === 'manual' ? [
    { url: 'https://example.com/docs', title: 'Manual', visitedAt: Date.now() },
  ] : [] }) });
  t.after(() => ui.window.close());
  ui.input.value = 'manual';
  ui.input.dispatchEvent(new ui.window.Event('input'));
  await new Promise(setImmediate);
  assert.match(ui.document.querySelector('#suggestions').textContent, /Manual/);
  ui.key('ArrowDown');
  ui.key('Enter');
  assert.deepEqual(ui.events, [['submit', 'https://example.com/docs']]);
});

test('a past search runs as a search even if it resembles a website address', async (t) => {
  const queries = [];
  const ui = await palette({ history: async () => ({ urls: [], searches: [{ query: 'example.edu', searchedAt: Date.now() }] }),
    search: (query) => queries.push(query),
  });
  t.after(() => ui.window.close());
  const row = [...ui.document.querySelectorAll('[role="option"]')].find((option) => option.textContent.includes('Past search'));
  assert.ok(row, 'displays the history result as a search');
  row.click();
  assert.deepEqual(queries, ['example.edu']);
});

test('live suggestions debounce opt-in typing and ignore results after opt-out', async (t) => {
  const calls = [];
  const requests = [];
  let changeSetting;
  const ui = await palette({
    get: async () => ({ account: { id: 'a', name: 'Work Test', badge: '#0037B0' }, googleSuggestions: false }),
    onSuggestionsSetting: (callback) => { changeSetting = callback; },
    history: async () => ({ urls: [], searches: [{ query: 'Local match', searchedAt: 1 }] }),
    suggest: (text) => { calls.push(text); return new Promise((resolve) => requests.push(resolve)); },
  });
  t.after(() => ui.window.close());
  const type = (text) => { ui.input.value = text; ui.input.dispatchEvent(new ui.window.Event('input')); };
  const pause = () => new Promise((resolve) => setTimeout(resolve, 400));
  type('not sent');
  await pause();
  assert.deepEqual(calls, []);
  changeSetting(true);
  type('first edit');
  type('last edit');
  await pause();
  assert.deepEqual(calls, ['last edit']);
  changeSetting(false);
  requests[0](['Late result']);
  await new Promise(setImmediate);
  assert.doesNotMatch(ui.document.querySelector('#suggestions').textContent, /Late result/);
  assert.match(ui.document.querySelector('#suggestions').textContent, /Local match/);
});

test('a selected Google suggestion runs as a Google search', async (t) => {
  const queries = [];
  const ui = await palette({
    get: async () => ({ account: { id: 'a', name: 'Work Test', badge: '#0037B0' }, googleSuggestions: true }),
    history: async () => ({ urls: [], searches: [] }), suggest: async () => ['example.edu'], search: (query) => queries.push(query),
  });
  t.after(() => ui.window.close());
  ui.input.value = 'sample';
  ui.input.dispatchEvent(new ui.window.Event('input'));
  await new Promise((resolve) => setTimeout(resolve, 400));
  ui.key('ArrowDown');
  ui.key('Enter');
  assert.deepEqual(queries, ['example.edu']);
});
