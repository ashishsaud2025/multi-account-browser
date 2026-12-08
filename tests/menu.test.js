const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAppMenuTemplate, buildTrayTemplate } = require('../src/main/menu');

const accounts = Array.from({ length: 11 }, (_, i) => ({ id: `a${i}`, name: `Acc ${i}`, emoji: i === 0 ? '🙂' : '' }));
const calls = [];
const rec = (name) => (...args) => calls.push([name, ...args]);
const actions = new Proxy({}, { get: (_t, name) => rec(String(name)) });
const ctx = (over = {}) => ({
  accounts, activeId: 'a1', settings: { hoverOpen: true, closeToTray: false }, hasTools: true, zoom: 1, actions, ...over,
});
const find = (tpl, menu) => tpl.find((m) => m.label === menu).submenu;

test('the first nine accounts get Ctrl+1 to Ctrl+9, the active one is checked', () => {
  const items = find(buildAppMenuTemplate(ctx()), 'Accounts').filter((i) => i.type === 'radio');
  assert.equal(items.length, 9);
  assert.equal(items[0].accelerator, 'CmdOrCtrl+1');
  assert.equal(items[8].accelerator, 'CmdOrCtrl+9');
  assert.deepEqual(items.map((i) => i.checked), [false, true, false, false, false, false, false, false, false]);
  assert.equal(items[0].label, '🙂 Acc 0');
});

test('chat items are disabled on sites without chat tools', () => {
  const chat = find(buildAppMenuTemplate(ctx({ hasTools: false })), 'Chat');
  assert.ok(chat.filter((i) => i.label).every((i) => i.enabled === false));
  const on = find(buildAppMenuTemplate(ctx({ hasTools: true })), 'Chat');
  assert.ok(on.filter((i) => i.label).every((i) => i.enabled === true));
});

test('zoom items use the current zoom level', () => {
  calls.length = 0;
  const view = find(buildAppMenuTemplate(ctx({ zoom: 1.2 })), 'View');
  view.find((i) => i.label === 'Zoom in').click();
  view.find((i) => i.label === 'Zoom out').click();
  view.find((i) => i.label === 'Reset zoom').click();
  assert.deepEqual(calls.map((c) => [c[0], Number(c[1].toFixed(2))]), [['setZoom', 1.3], ['setZoom', 1.1], ['setZoom', 1]]);
});

test('settings checkboxes report their new value', () => {
  calls.length = 0;
  const s = find(buildAppMenuTemplate(ctx()), 'Settings');
  s[0].click({ checked: false });
  s[1].click({ checked: true });
  assert.deepEqual(calls, [['setHoverOpen', false], ['setCloseToTray', true]]);
});

test('tray lists every account and can quit', () => {
  const t = buildTrayTemplate(ctx());
  assert.equal(t.filter((i) => i.type === 'radio').length, 11);
  assert.equal(t[t.length - 1].label, 'Quit');
});
