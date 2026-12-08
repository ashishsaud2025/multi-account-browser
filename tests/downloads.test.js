const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDownloads, HISTORY_MAX } = require('../src/main/downloads');
const { FakeDownloadItem } = require('./helpers/fake-electron');

function setup(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-dl-'));
  const historyFile = path.join(dir, 'downloads.json');
  const clock = { t: 1_000_000 };
  const events = { changes: [], started: [], done: [] };
  const names = { a1: 'Work' };
  const dm = createDownloads({
    dir: () => dir,
    ask: () => Boolean(over.ask),
    accountName: (id) => names[id] || '',
    historyFile,
    now: () => clock.t,
    onChange: (s) => events.changes.push(s),
    onStart: (i) => events.started.push(i),
    onDone: (i) => events.done.push(i),
  });
  const ses = { listeners: {}, downloaded: [], on(n, f) { this.listeners[n] = f; }, downloadURL(u) { this.downloaded.push(u); } };
  dm.attach(ses, 'a1');
  const start = (opts) => { const item = new FakeDownloadItem(opts); ses.listeners['will-download']({}, item); return item; };
  return { dm, dir, historyFile, clock, events, ses, start, names };
}
const only = (dm) => dm.snapshot().items[0];

test('a download goes straight into the folder, and an existing file is not overwritten', () => {
  const { dm, dir, start } = setup();
  fs.writeFileSync(path.join(dir, 'report.pdf'), 'old');
  const item = start({ filename: 'report.pdf' });
  assert.equal(item.savePath, path.join(dir, 'report (1).pdf'));
  assert.equal(only(dm).name, 'report.pdf');
  assert.equal(only(dm).account, 'Work');
});

test('hostile file names cannot escape the folder', () => {
  const { dir, start } = setup();
  const item = start({ filename: '../../../etc/passwd' });
  assert.equal(path.dirname(item.savePath), dir);
});

test('progress, speed, time left and percentage', () => {
  const { dm, clock, start } = setup();
  const item = start({ total: 10_000_000 });
  clock.t += 1000;
  item.progress(2_000_000);
  clock.t += 1000;
  item.progress(4_000_000);
  const d = only(dm);
  assert.equal(d.state, 'progressing');
  assert.equal(d.percent, 40);
  assert.ok(d.speed > 1_000_000 && d.speed < 3_000_000, `speed ${d.speed}`);
  assert.ok(d.eta > 2 && d.eta < 6, `eta ${d.eta}`);
});

test('the overall percentage is only given when every running download knows its size', () => {
  const { dm, start } = setup();
  const a = start({ total: 1000 });
  a.progress(500);
  assert.equal(dm.snapshot().percent, 50);
  const b = start({ total: 0 });
  b.progress(100);
  assert.equal(dm.snapshot().percent, null);
  assert.equal(dm.snapshot().active, 2);
  assert.equal(only(dm).percent, null); // unknown size
});

test('pause and resume, then cancel', () => {
  const { dm, start, events } = setup();
  const item = start();
  item.progress(100);
  const id = only(dm).id;
  dm.togglePause(id);
  assert.equal(item.paused, true);
  assert.equal(only(dm).paused, true);
  assert.equal(only(dm).speed, 0);
  dm.togglePause(id);
  assert.equal(item.paused, false);
  dm.cancel(id);
  assert.equal(only(dm).state, 'cancelled');
  assert.equal(dm.activeCount(), 0);
  assert.equal(events.done.length, 1);
});

test('a finished download is reported, remembered, and restored on the next run', () => {
  const { dm, dir, historyFile, start, events, clock } = setup();
  const item = start({ filename: 'a.zip', total: 5000 });
  item.progress(2500);
  fs.writeFileSync(item.savePath, 'x'); // the file now exists on disk
  clock.t += 5000;
  item.finish();
  assert.equal(only(dm).state, 'completed');
  assert.equal(only(dm).missing, false);
  assert.equal(events.done[0].state, 'completed');
  assert.equal(JSON.parse(fs.readFileSync(historyFile, 'utf8')).length, 1);

  const again = createDownloads({ dir: () => dir, ask: () => false, accountName: () => 'Work', historyFile });
  again.load();
  assert.equal(again.snapshot().items[0].name, 'a.zip');
  assert.equal(again.snapshot().items[0].state, 'completed');

  fs.rmSync(item.savePath);
  assert.equal(again.snapshot().items[0].missing, true); // moved or deleted since
});

test('running downloads are not written to the history', () => {
  const { start, historyFile, dm } = setup();
  start().progress(10);
  dm.clearFinished();
  assert.deepEqual(JSON.parse(fs.readFileSync(historyFile, 'utf8')), []);
});

test('a failed download can be tried again, a completed one cannot', () => {
  const { dm, ses, start } = setup();
  const bad = start({ url: 'https://example.com/x.bin' });
  bad.finish('interrupted');
  assert.equal(only(dm).state, 'failed');
  assert.equal(dm.retry(only(dm).id), true);
  assert.deepEqual(ses.downloaded, ['https://example.com/x.bin']);
  assert.equal(dm.snapshot().items.length, 0); // the old entry makes way for the new attempt

  const ok = start();
  ok.finish();
  assert.equal(dm.retry(only(dm).id), false);

  const blob = start({ url: 'blob:https://example.com/123' });
  blob.finish('interrupted');
  assert.equal(dm.retry(only(dm).id), false); // only ordinary web addresses
});

test('an interrupted download can be resumed when Electron says it can', () => {
  const { dm, start } = setup();
  const item = start();
  item.progress(100, 'interrupted');
  assert.equal(only(dm).state, 'interrupted');
  assert.equal(only(dm).resumable, true);
  dm.togglePause(only(dm).id);
  assert.equal(only(dm).state, 'progressing');
});

test('when asking where to save, Electron chooses the place and a cancelled dialog leaves no trace', () => {
  const { dm, start } = setup({ ask: true });
  const item = start({ filename: 'a.txt' });
  assert.equal(item.savePath, ''); // not set by us: Electron shows its Save dialog

  item.cancel(); // closed the dialog
  assert.equal(dm.snapshot().items.length, 0);

  const chosen = start({ filename: 'a.txt' });
  chosen.savePath = path.join(os.tmpdir(), 'renamed.txt'); // what the user picked
  chosen.finish();
  assert.equal(only(dm).name, 'renamed.txt');
});

test('clearing removes finished downloads but keeps running ones', () => {
  const { dm, start } = setup();
  start().finish();
  const running = start();
  running.progress(1);
  dm.clearFinished();
  assert.equal(dm.snapshot().items.length, 1);
  assert.equal(only(dm).state, 'progressing');
});

test('removing a single entry works, and a running one cannot be removed', () => {
  const { dm, start } = setup();
  const done = start();
  done.finish();
  const running = start();
  running.progress(1);
  dm.remove(dm.snapshot().items.find((i) => i.state === 'progressing').id);
  assert.equal(dm.snapshot().items.length, 2);
  dm.remove(dm.snapshot().items.find((i) => i.state === 'completed').id);
  assert.equal(dm.snapshot().items.length, 1);
});

test('only the latest downloads are remembered', () => {
  const { dm, start } = setup();
  for (let i = 0; i < HISTORY_MAX + 5; i += 1) start({ filename: `f${i}.txt` }).finish();
  assert.equal(dm.snapshot().items.length, HISTORY_MAX);
  assert.equal(dm.snapshot().items[0].name, `f${HISTORY_MAX + 4}.txt`); // newest first
});

test('the account name follows renames, and is kept after the account is gone', () => {
  const { dm, start, names } = setup();
  start().finish();
  names.a1 = 'Work 2';
  assert.equal(only(dm).account, 'Work 2');
  delete names.a1;
  assert.equal(only(dm).account, 'Work'); // the name it had when the download started
});

test('progress updates are batched, but the start and the end are immediate', async () => {
  const { start, events } = setup();
  const item = start({ total: 100 });
  const afterStart = events.changes.length;
  assert.ok(afterStart >= 1);
  for (let i = 1; i <= 20; i += 1) item.progress(i);
  assert.equal(events.changes.length, afterStart); // nothing yet
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(events.changes.length, afterStart + 1);
  item.finish();
  assert.equal(events.changes.length, afterStart + 2);
});
