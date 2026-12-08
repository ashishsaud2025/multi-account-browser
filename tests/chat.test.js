const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeMessages, asText, asMarkdown, lastReply, safeName } = require('../src/main/chat');

const m = (role, text, md) => ({ role, text, md: md || text });

test('merging overlapping snapshots keeps order and drops repeats', () => {
  const all = [];
  const ids = new Set();
  mergeMessages(all, ids, [m('user', 'Q1'), m('assistant', 'A1'), m('user', 'Q2')], true);
  mergeMessages(all, ids, [m('assistant', 'A1'), m('user', 'Q2'), m('assistant', 'A2'), m('user', 'Q3')], false);
  mergeMessages(all, ids, [m('user', 'Q3'), m('assistant', 'A3')], false);
  mergeMessages(all, ids, [m('user', 'Q3'), m('assistant', 'A3')], false);
  assert.deepEqual(all.map((x) => x.text), ['Q1', 'A1', 'Q2', 'A2', 'Q3', 'A3']);
});

test('a snapshot that shares nothing is appended after the first pass', () => {
  const all = [];
  const ids = new Set();
  mergeMessages(all, ids, [m('user', 'one')], true);
  mergeMessages(all, ids, [m('user', 'two')], false);
  assert.deepEqual(all.map((x) => x.text), ['one', 'two']);
});

test('plain text format', () => {
  assert.equal(asText([m('user', 'Hi'), m('assistant', 'Hello')]), 'You:\nHi\n\n---\n\nAssistant:\nHello');
});

test('markdown format has a title and a heading per message', () => {
  const md = asMarkdown({ title: 'Trip', messages: [m('user', 'Hi'), m('assistant', 'Hello', '**Hello**')], fallbackText: '' });
  assert.match(md, /^# Trip\n\n## You\n\nHi\n\n---\n\n## Assistant\n\n\*\*Hello\*\*\n$/);
});

test('markdown falls back to page text when no messages were found', () => {
  assert.equal(asMarkdown({ title: 'T', messages: [], fallbackText: 'page words' }), '# T\n\npage words\n');
});

test('last reply ignores your own messages', () => {
  assert.equal(lastReply([m('assistant', 'a'), m('user', 'u')]).text, 'a');
  assert.equal(lastReply([m('user', 'u')]), null);
});

test('file names lose characters Windows does not allow', () => {
  assert.equal(safeName('a/b:c*d?'), 'abcd');
  assert.equal(safeName('???'), 'chat');
  assert.equal(safeName('x'.repeat(200)).length, 80);
});
