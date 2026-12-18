const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPastSearches } = require('../src/main/past-searches');

test('past searches persist, deduplicate, and stay isolated by account', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-searches-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'past.json');
  let now = 0;
  const searches = createPastSearches(file, { now: () => ++now });
  searches.record('a', 'alpha tests');
  searches.record('a', ' Alpha Tests ');
  searches.record('a', '   ');
  searches.record('b', 'alpha private');
  const restored = createPastSearches(file);
  assert.deepEqual(restored.find('a', 'TESTS'), [{ query: 'Alpha Tests', searchedAt: 2 }]);
  assert.equal(restored.find('a', '').length, 1);
  restored.removeAccount('a');
  assert.deepEqual(createPastSearches(file).find('a', ''), []);
  assert.equal(createPastSearches(file).find('b', '')[0].query, 'alpha private');
});

test('past searches bound results and discard older records', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-searches-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'past.json');
  const searches = createPastSearches(file);
  for (let i = 0; i < 65; i++) searches.record('a', `Query ${i}`);
  assert.equal(searches.find('a', '').length, 5);
  assert.equal(searches.find('a', '')[0].query, 'Query 64');
  assert.deepEqual(searches.find('a', 'query 0'), []);
});

test('listing, removing and clearing searches preserves older entries and other accounts', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mab-searches-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'past.json');
  let now = 0;
  const searches = createPastSearches(file, { now: () => ++now });
  for (let i = 1; i <= 6; i++) searches.record('a', `Query ${i}`);
  searches.record('b', 'Query 2');
  assert.equal(searches.list?.('a')?.length, 6);
  assert.equal(searches.find('a', '').length, 5);
  assert.equal(searches.remove('a', 'Query 2'), true);
  assert.equal(searches.clearSince('a', 4), 3);
  const saved = createPastSearches(file);
  assert.deepEqual(saved.list('a').map((row) => row.query), ['Query 3', 'Query 1']);
  assert.equal(saved.find('b', 'Query 2').length, 1);
  assert.equal(saved.clearSince('a', -Infinity), 2);
  assert.deepEqual(createPastSearches(file).list('a'), []);
});
