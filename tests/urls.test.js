const test = require('node:test');
const assert = require('node:assert/strict');
const { toHttpUrl } = require('../src/main/urls');

const open = (s) => toHttpUrl(s, { allowSearch: false });
const search = (s) => toHttpUrl(s, { allowSearch: true });

test('adds https to bare domains', () => {
  assert.equal(open('example.com'), 'https://example.com/');
  assert.equal(open('example.com:8080/x'), 'https://example.com:8080/x');
});

test('uses http for localhost and IP addresses', () => {
  assert.equal(open('localhost:3000'), 'http://localhost:3000/');
  assert.equal(open('192.168.1.5:8080'), 'http://192.168.1.5:8080/');
});

test('keeps full http(s) addresses', () => {
  assert.equal(open('https://a.io'), 'https://a.io/');
  assert.equal(open('http://a.io/x?y=1'), 'http://a.io/x?y=1');
});

test('rejects plain words unless search is allowed', () => {
  assert.equal(open('hello world'), '');
  assert.equal(search('news today'), 'https://duckduckgo.com/?q=news%20today');
});

test('never turns other schemes into a page', () => {
  for (const s of ['javascript:alert(1)', 'mailto:a@b.com', 'data:text/html,hi.there', 'file:///etc/passwd', 'ftp://x.com']) {
    assert.equal(open(s), '', s);
  }
  assert.equal(search('javascript:alert(1)').startsWith('https://duckduckgo.com/'), true);
});

test('empty input gives nothing', () => {
  assert.equal(open(''), '');
  assert.equal(open('   '), '');
  assert.equal(search(undefined), '');
});
