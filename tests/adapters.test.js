const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { adapterFor, ADAPTERS } = require('../src/adapters');

test('finds the adapter by hostname, including subdomains', () => {
  assert.equal(adapterFor('https://claude.ai/chat/abc').id, 'claude');
  assert.equal(adapterFor('https://www.claude.ai/new').id, 'claude');
});

test('other sites and bad input have no adapter', () => {
  assert.equal(adapterFor('https://example.com'), null);
  assert.equal(adapterFor('https://notclaude.ai'), null);
  assert.equal(adapterFor(''), null);
  assert.equal(adapterFor('not a url'), null);
});

test('every adapter has what the app needs', () => {
  for (const a of ADAPTERS) {
    assert.ok(a.id && a.hosts instanceof RegExp && a.userSelector && a.newChatUrl, a.id);
    assert.ok(fs.existsSync(a.scriptPath), `${a.id}: script exists`);
  }
});
