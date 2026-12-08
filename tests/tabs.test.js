const test = require('node:test');
const assert = require('node:assert/strict');
const { makeTab, normalizeTabs, addTab, planClose, cycle, tabLabel, activeTabOf } = require('../src/main/tabs');

const acct = (ids, active = ids[0]) => ({ tabs: ids.map((id) => ({ id, url: '', title: '' })), activeTab: active });

test('a new tab only keeps http(s) addresses', () => {
  assert.equal(makeTab('https://a.io/').url, 'https://a.io/');
  assert.equal(makeTab('javascript:alert(1)').url, '');
  assert.equal(makeTab().url, '');
});

test('normalizeTabs always gives at least one tab and a valid active tab', () => {
  const n = normalizeTabs(undefined, 'x');
  assert.equal(n.tabs.length, 1);
  assert.equal(n.activeTab, n.tabs[0].id);
});

test('addTab puts the tab after the given one, or at the end', () => {
  const a = acct(['a', 'b', 'c']);
  addTab(a, '', 'a');
  assert.equal(a.tabs[1].url, '');
  assert.deepEqual([a.tabs[0].id, a.tabs[2].id, a.tabs[3].id], ['a', 'b', 'c']);
  const last = addTab(a, 'https://z.io/');
  assert.equal(a.tabs.at(-1), last);
});

test('closing the active tab shows its right neighbour, or the left one when it was last', () => {
  assert.deepEqual(planClose(acct(['a', 'b', 'c'], 'b'), 'b'), { kind: 'remove', next: 'c' });
  assert.deepEqual(planClose(acct(['a', 'b', 'c'], 'c'), 'c'), { kind: 'remove', next: 'b' });
  assert.deepEqual(planClose(acct(['a', 'b', 'c'], 'a'), 'a'), { kind: 'remove', next: 'b' });
});

test('closing another tab keeps the active one', () => {
  assert.deepEqual(planClose(acct(['a', 'b', 'c'], 'a'), 'c'), { kind: 'remove', next: 'a' });
});

test('the last tab is reset, an unknown tab is ignored', () => {
  assert.deepEqual(planClose(acct(['a']), 'a'), { kind: 'reset' });
  assert.deepEqual(planClose(acct(['a', 'b']), 'zzz'), { kind: 'none' });
});

test('cycling wraps around in both directions', () => {
  const a = acct(['a', 'b', 'c'], 'c');
  assert.equal(cycle(a, 1), 'a');
  assert.equal(cycle(acct(['a', 'b', 'c'], 'a'), -1), 'c');
});

test('tab labels use the title, then the host, then "New tab"', () => {
  assert.equal(tabLabel({ title: ' Hello ', url: 'https://x.io' }), 'Hello');
  assert.equal(tabLabel({ title: '', url: 'https://www.example.com/a' }), 'example.com');
  assert.equal(tabLabel({ title: '', url: '' }), 'New tab');
});

test('activeTabOf falls back to the first tab', () => {
  assert.equal(activeTabOf({ tabs: [{ id: 'a' }], activeTab: 'gone' }).id, 'a');
});
