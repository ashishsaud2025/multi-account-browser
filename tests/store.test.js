const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadData, saveData } = require('../src/main/store');
const { DEFAULT_SETTINGS } = require('../src/main/config');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mab-')), 'accounts.json');

test('missing file gives one default account and default settings', () => {
  const d = loadData(tmp());
  assert.equal(d.accounts.length, 1);
  assert.equal(d.accounts[0].name, 'Account 1');
  assert.equal(d.accounts[0].url, '');
  assert.equal(d.activeId, d.accounts[0].id);
  assert.deepEqual(d.settings, DEFAULT_SETTINGS);
});

test('damaged file is treated like a first run', () => {
  const f = tmp();
  fs.writeFileSync(f, '{ not json');
  assert.equal(loadData(f).accounts.length, 1);
});

test('accounts from the earliest build (no url) keep their claude.ai start page', () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify({ accounts: [{ id: 'a', name: 'Old' }], activeId: 'a' }));
  const d = loadData(f);
  assert.equal(d.accounts[0].url, 'https://claude.ai');
  assert.equal(d.accounts[0].zoom, 1);
});

test('an empty start page is kept empty', () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify({ accounts: [{ id: 'a', name: 'New', url: '' }], activeId: 'a' }));
  assert.equal(loadData(f).accounts[0].url, '');
});

test('unknown active account falls back to the first one', () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify({ accounts: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], activeId: 'zzz' }));
  assert.equal(loadData(f).activeId, 'a');
});

test('older settings files get the new defaults filled in', () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify({ accounts: [{ id: 'a', name: 'A' }], settings: { hoverOpen: false } }));
  const s = loadData(f).settings;
  assert.equal(s.hoverOpen, false);
  assert.equal(s.closeToTray, DEFAULT_SETTINGS.closeToTray);
});

test('save then load round-trips', () => {
  const f = tmp();
  const data = {
    accounts: [{ id: 'a', name: 'A', url: 'https://x.io/', color: '#1D4ED8', emoji: '🙂', zoom: 1.2 }],
    activeId: 'a',
    settings: { ...DEFAULT_SETTINGS, sidebarOpen: false },
  };
  saveData(f, data);
  assert.deepEqual(loadData(f), data);
});
