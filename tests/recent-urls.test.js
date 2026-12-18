const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRecentUrls } = require('../src/main/recent-urls');

test('recent URLs deduplicate visits, search by title or address, and persist only within the account', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-recent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'recent.json');
  let now = 0;
  const visits = createRecentUrls(file, { now: () => ++now });
  visits.record('a', { url: 'https://example.com/manual', title: 'Guide' });
  visits.record('a', { url: 'https://example.com/notes', title: 'Notes' });
  visits.retitle('a', { url: 'https://example.com/manual', title: 'Complete Guide' });
  assert.equal(visits.find('a', '')[0].title, 'Notes', 'retitling a background tab is not a visit');
  visits.record('a', { url: 'https://example.com/notes', title: 'Notes updated' });
  visits.record('b', { url: 'https://example.net/private', title: 'Complete Guide' });
  const restored = createRecentUrls(file);
  assert.deepEqual(restored.find('a', 'GUIDE'), [{ url: 'https://example.com/manual', title: 'Complete Guide', visitedAt: 1 }]);
  assert.deepEqual(restored.find('a', 'example.com').map((row) => row.title), ['Notes updated', 'Complete Guide']);
  restored.removeAccount('a');
  assert.deepEqual(createRecentUrls(file).find('a', ''), []);
  assert.equal(createRecentUrls(file).find('b', '')[0].url, 'https://example.net/private');
});

test('recent URLs bound the stored history and omit unsuitable destinations', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-recent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'recent.json');
  const visits = createRecentUrls(file);
  for (let i = 0; i < 65; i++) visits.record('a', { url: `https://example.org/p/${i}`, title: `Page ${i}` });
  for (const url of ['file:///app/start', 'https://user:pass@example.com/', 'https://www.google.com/search?q=private']) {
    visits.record('a', { url, title: 'Excluded' });
  }
  assert.equal(visits.find('a', '').length, 5);
  assert.equal(visits.find('a', 'page 0').length, 0);
  assert.equal(visits.find('a', 'excluded').length, 0);
  assert.equal(visits.find('a', '')[0].title, 'Page 64');
});

test('listing and removing visits shares the existing account history and respects the cutoff', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-recent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'recent.json');
  let now = 0;
  const visits = createRecentUrls(file, { now: () => ++now });
  for (let i = 1; i <= 6; i++) visits.record('a', { url: `https://example.org/${i}` });
  visits.record('b', { url: 'https://example.org/3' });
  assert.equal(visits.list?.('a')?.length, 6);
  assert.equal(visits.find('a', '').length, 5);
  assert.equal(visits.remove('a', 'https://example.org/2'), true);
  assert.equal(visits.clearSince('a', 4), 3);
  const saved = createRecentUrls(file);
  assert.deepEqual(saved.list('a').map((row) => row.url), ['https://example.org/3', 'https://example.org/1']);
  assert.equal(saved.find('a', '/2').length, 0);
  assert.equal(saved.list('b')[0].url, 'https://example.org/3');
});

test('an explicit deletion is retryable when the updated history cannot be written', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-history-write-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'recent.json');
  const visits = createRecentUrls(file);
  const url = 'https://example.org/kept';
  visits.record('a', { url });
  fs.mkdirSync(`${file}.tmp`);
  assert.throws(() => visits.remove('a', url), /save history/i);
  assert.equal(visits.list('a')[0].url, url);
  assert.throws(() => visits.clearSince('a', -Infinity), /save history/i);
  assert.equal(visits.list('a')[0].url, url);
  fs.rmdirSync(`${file}.tmp`);
  assert.equal(visits.remove('a', url), true);
  assert.deepEqual(createRecentUrls(file).list('a'), []);
});
