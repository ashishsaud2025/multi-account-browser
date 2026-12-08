const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { safeFileName, uniquePath } = require('../src/main/files');
const fmt = require('../src/renderer/shared/format');

test('file names from websites are made safe', () => {
  assert.equal(safeFileName('report.pdf'), 'report.pdf');
  assert.equal(safeFileName('..\\..\\evil/../a:b?.txt'), 'a_b_.txt');
  assert.equal(safeFileName('CON.txt'), '_CON.txt');
  assert.equal(safeFileName('name.  '), 'name');
  assert.equal(safeFileName(''), 'download');
  assert.equal(safeFileName(undefined), 'download');
  const long = safeFileName('a'.repeat(400) + '.zip');
  assert.ok(long.length <= 180 && long.endsWith('.zip'));
});

test('an existing file is never overwritten: a number is added instead', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-dl-'));
  assert.equal(uniquePath(dir, 'a.txt'), path.join(dir, 'a.txt'));
  fs.writeFileSync(path.join(dir, 'a.txt'), '');
  assert.equal(uniquePath(dir, 'a.txt'), path.join(dir, 'a (1).txt'));
  fs.writeFileSync(path.join(dir, 'a (1).txt'), '');
  assert.equal(uniquePath(dir, 'a.txt'), path.join(dir, 'a (2).txt'));
  fs.writeFileSync(path.join(dir, 'noext'), '');
  assert.equal(uniquePath(dir, 'noext'), path.join(dir, 'noext (1)'));
});

test('sizes, speeds and times read naturally', () => {
  assert.equal(fmt.bytes(512), '512 B');
  assert.equal(fmt.bytes(48 * 1024), '48 KB');
  assert.equal(fmt.bytes(1.2 * 1048576), '1.2 MB');
  assert.equal(fmt.bytes(18.4 * 1048576), '18.4 MB');
  assert.equal(fmt.bytes(-1), '');
  assert.equal(fmt.progress(4.2 * 1048576, 6.8 * 1048576), '4.2 / 6.8 MB');
  assert.equal(fmt.progress(2048, 0), '2 KB');            // total unknown
  assert.equal(fmt.speed(1.4 * 1048576), '1.4 MB/s');
  assert.equal(fmt.speed(0), '');
  assert.equal(fmt.eta(2), '2s left');
  assert.equal(fmt.eta(125), '3m left');
  assert.equal(fmt.eta(3900), '1h 5m left');
  assert.equal(fmt.eta(Infinity), '');
  assert.equal(fmt.ago(0, 30_000), 'Just now');
  assert.equal(fmt.ago(0, 14 * 60_000), '14m ago');
  assert.equal(fmt.ago(0, 3 * 3600_000), '3h ago');
  assert.equal(fmt.ago(0, 2 * 86400_000), '2d ago');
});

test('files get an icon by type', () => {
  assert.equal(fmt.kind('a.ZIP').icon, 'folder_zip');
  assert.equal(fmt.kind('data.csv').icon, 'table_chart');
  assert.equal(fmt.kind('notes.md').icon, 'markdown');
  assert.equal(fmt.kind('pic.png').icon, 'image');
  assert.equal(fmt.kind('mystery').icon, 'description');
});
