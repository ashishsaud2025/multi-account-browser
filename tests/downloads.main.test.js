// Main-process integration tests for downloads.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFakeElectron, FakeDownloadItem } = require('./helpers/fake-electron');

const fake = createFakeElectron();
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? fake.electron : originalLoad.call(this, request, ...rest);
};

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const call = (name, ...args) => fake.handlers[name](null, ...args);
const toastView = () => fake.log.views[1];
const tabbar = () => fake.log.views[2];
const popover = () => fake.log.views[3];
const win = () => fake.log.windows[0];
const menuItem = (menu, label) => fake.log.menus.at(-1).find((m) => m.label === menu).submenu.find((i) => i.label === label);
const lastToast = () => toastView().webContents.scripts.at(-1) || '';
const pushed = (view) => view.webContents.sent.filter((s) => s[0] === 'downloads-state').at(-1)?.[1];
let ses;
const startDownload = (opts) => {
  const item = new FakeDownloadItem(opts);
  ses.listeners['will-download'].forEach((fn) => fn({}, item));
  return item;
};

test.before(async () => {
  require('../src/main/index.js');
  await tick(20);
  const id = (await call('accounts:get')).accounts[0].id;
  ses = fake.sessions.get(`persist:acc-${id}`);
});
test.after(() => { Module._load = originalLoad; });

test('the downloads list exists but is not on screen until asked for', () => {
  assert.equal(popover().background, '#00000000');
  assert.ok(fs.existsSync(popover().opts.webPreferences.preload));
  assert.ok(fs.existsSync(popover().webContents.loaded[0][1]));
  assert.ok(!win().children.includes(popover()));
  assert.ok(ses.listeners['will-download'], 'the account session reports downloads');
});

test('Ctrl+J opens it under the tab strip at the right edge, on top, and gives it focus', async () => {
  if (process.platform === 'win32') menuItem('View', 'Immersive mode').click();
  assert.equal(menuItem('View', 'Downloads').accelerator, 'CmdOrCtrl+J');
  menuItem('View', 'Downloads').click();
  assert.ok(win().children.includes(popover()));
  assert.equal(win().children.at(-1), popover());
  const titleHeight = process.platform === 'win32' ? 36 : 0;
  assert.deepEqual(popover().bounds, { x: 680, y: 46 + titleHeight, width: 600, height: 460 });
  assert.equal(pushed(tabbar()).open, true);
  assert.equal(pushed(popover()).open, true);
});

test('the open panel fits inside a smaller browser window and grows back on resize', () => {
  const getContentSize = win().getContentSize;
  try {
    win().getContentSize = () => [700, 440];
    win().emit('resize');
    const titleHeight = process.platform === 'win32' ? 36 : 0;
    assert.deepEqual(popover().bounds, { x: 100, y: 46 + titleHeight, width: 600, height: 386 - titleHeight });
  } finally {
    win().getContentSize = getContentSize;
    win().emit('resize');
  }
  assert.equal(popover().bounds.height, 460);
});

test('clicking elsewhere closes it, and the same click on the button does not reopen it', async () => {
  popover().webContents.emit('blur');
  assert.ok(!win().children.includes(popover()));
  assert.equal(pushed(tabbar()).open, false);

  await call('downloads:toggle'); // the button click that caused the blur
  assert.ok(!win().children.includes(popover()));
  await tick(300);
  await call('downloads:toggle'); // a real, later click
  assert.ok(win().children.includes(popover()));
  await call('downloads:hide');
  assert.ok(!win().children.includes(popover()));
});

test('a download is saved to the folder, announced, and shown with progress', async () => {
  const item = startDownload({ filename: 'design.pdf', total: 6_800_000 });
  // the fake's "Downloads" folder is its app-data folder, the parent of the user-data folder
  assert.equal(path.dirname(item.savePath), path.dirname(fake.userData));
  assert.equal(path.basename(item.savePath), 'design.pdf');
  assert.match(lastToast(), /Downloading design\.pdf/);

  item.progress(3_400_000);
  await tick(300);
  const s = pushed(tabbar());
  assert.equal(s.active, 1);
  assert.equal(s.percent, 50);
  assert.equal(s.items[0].name, 'design.pdf');
  assert.equal(s.items[0].account, 'Account 1');
  assert.ok(typeof s.folder === 'string' && s.folder.length > 0);
  assert.deepEqual(pushed(popover()).items.map((i) => i.name), ['design.pdf']);

  fs.writeFileSync(item.savePath, 'pdf');
  item.finish();
  assert.match(lastToast(), /Downloaded design\.pdf/);
  assert.equal(pushed(tabbar()).active, 0);
  assert.equal(pushed(tabbar()).items[0].state, 'completed');
});

test('show in folder opens the file location, or warns when the file is gone', async () => {
  const s = await call('downloads:get');
  const id = s.items[0].id;
  await call('downloads:show', id);
  assert.equal(fake.log.shown.length, 1);
  assert.ok(fake.log.shown[0].endsWith('design.pdf'));

  fs.rmSync(fake.log.shown[0]);
  await call('downloads:show', id);
  assert.equal(fake.log.shown.length, 1);
  assert.match(lastToast(), /moved or deleted/);
  await call('downloads:show', 'unknown-id');
  assert.match(lastToast(), /moved or deleted/);
});

test('pause, cancel, retry and clear work from the list', async () => {
  const item = startDownload({ filename: 'big.zip', total: 1000 });
  item.progress(100);
  const id = (await call('downloads:get')).items[0].id;
  await call('downloads:pause', id);
  assert.equal(item.paused, true);
  await call('downloads:cancel', id);
  assert.equal((await call('downloads:get')).items[0].state, 'cancelled');

  await call('downloads:retry', id);
  assert.deepEqual(ses.downloaded, ['https://example.com/file.bin']);

  const blob = startDownload({ url: 'blob:https://example.com/1' });
  blob.finish('interrupted');
  const blobId = (await call('downloads:get')).items[0].id;
  await call('downloads:retry', blobId);
  assert.match(lastToast(), /cannot be retried/);

  await call('downloads:clear');
  assert.equal((await call('downloads:get')).items.length, 0);
});

test('"Ask where to save" hands the choice to Electron', async () => {
  const before = startDownload({ filename: 'x.txt' });
  assert.notEqual(before.savePath, '');
  menuItem('Settings', 'Ask where to save each download').click({ checked: true });
  assert.equal((await call('downloads:get')).ask, true);
  const asked = startDownload({ filename: 'y.txt' });
  assert.equal(asked.savePath, '');
  menuItem('Settings', 'Ask where to save each download').click({ checked: false });
  assert.equal((await call('downloads:get')).ask, false);
});

test('the download folder can be changed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-chosen-'));
  fake.log.nextFolder = dir;
  await menuItem('Settings', 'Download folder…').click();
  await tick(10);
  assert.match(lastToast(), /Downloads now go to/);
  const item = startDownload({ filename: 'z.txt' });
  assert.equal(path.dirname(item.savePath), dir);

  await call('downloads:folder');
  assert.equal(fake.log.opened.at(-1), dir);
});

test('a blob link opened in a new tab is downloaded instead', async () => {
  const wc = fake.log.views.slice(4).find((v) => v.visible).webContents;
  assert.equal(wc.openHandler({ url: 'blob:https://example.com/abc', disposition: 'foreground-tab' }).action, 'deny');
  assert.deepEqual(wc.downloaded, ['blob:https://example.com/abc']);
});

test('finished downloads are written to disk so they survive a restart', async () => {
  const file = path.join(fake.userData, 'downloads.json');
  assert.ok(fs.existsSync(file));
  assert.ok(Array.isArray(JSON.parse(fs.readFileSync(file, 'utf8'))));
});
