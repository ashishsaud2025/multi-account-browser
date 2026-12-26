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
  fs.writeFileSync(f, JSON.stringify({ accounts: [{ id: 'a', name: 'A' }], settings: { hoverOpen: false, sidebarOpen: true } }));
  const s = loadData(f).settings;
  assert.equal(s.hoverOpen, false);
  assert.equal(s.sidebarOpen, true);
  assert.equal(s.sidebarStyle, 'edge');
  assert.equal(s.closeToTray, DEFAULT_SETTINGS.closeToTray);
});

test('invalid sidebar styles fall back to Edge hover', () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify({ settings: { sidebarStyle: 'other' } }));
  assert.equal(loadData(f).settings.sidebarStyle, 'edge');
});

test('save then load round-trips', () => {
  const f = tmp();
  const data = {
    accounts: [{
      id: 'a', name: 'A', url: 'https://x.io/', color: '#1D4ED8', emoji: '🙂', zoom: 1.2,
      tabs: [{ id: 't1', url: 'https://x.io/', title: 'Home' }, { id: 't2', url: '', title: '' }], activeTab: 't2',
    }],
    activeId: 'a',
    settings: { ...DEFAULT_SETTINGS, sidebarOpen: false },
  };
  saveData(f, data);
  assert.deepEqual(loadData(f), data);
});

test('accounts saved before tabs existed get one tab on their start page', () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify({ accounts: [{ id: 'a', name: 'A', url: 'https://x.io/' }], activeId: 'a' }));
  const a = loadData(f).accounts[0];
  assert.equal(a.tabs.length, 1);
  assert.equal(a.tabs[0].url, '');
  assert.equal(a.activeTab, a.tabs[0].id);
});

test('saved tabs are cleaned: bad addresses dropped, duplicates removed, active tab repaired', () => {
  const f = tmp();
  const tabs = [
    { id: 't1', url: 'javascript:alert(1)', title: 'x' },
    { id: 't1', url: 'https://dup.example/', title: 'dup' },
    { id: 't2', url: 'file:///etc/passwd', title: 'y' },
    { id: 't3', url: 'https://ok.example/', title: 'z' },
    null,
    { url: 'https://no-id.example/' },
  ];
  fs.writeFileSync(f, JSON.stringify({ accounts: [{ id: 'a', name: 'A', url: '', tabs, activeTab: 'gone' }], activeId: 'a' }));
  const a = loadData(f).accounts[0];
  assert.deepEqual(a.tabs.map((t) => [t.id, t.url]), [['t1', ''], ['t2', ''], ['t3', 'https://ok.example/']]);
  assert.equal(a.activeTab, 't1');
});
