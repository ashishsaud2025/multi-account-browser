// Run the Claude page script against sample markup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const claude = require('../src/adapters/claude');

let JSDOM = null;
try { ({ JSDOM } = require('jsdom')); } catch { /* skipped below */ }

const code = fs.readFileSync(claude.scriptPath, 'utf8');

function run(html) {
  const dom = new JSDOM(html);
  // jsdom has no layout; provide a minimal innerText implementation.
  Object.defineProperty(dom.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const g = { document: global.document, Node: global.Node };
  global.document = dom.window.document;
  global.Node = dom.window.Node;
  try {
    return (0, eval)(code);
  } finally {
    global.document = g.document;
    global.Node = g.Node;
  }
}

const skip = JSDOM ? false : 'jsdom is not installed (run npm install)';

test('finds replies by class name when the site provides them', { skip }, () => {
  const r = run('<main><div data-testid="user-message">Hi</div><div class="font-claude-response"><p>Hello!</p></div></main>');
  assert.equal(r.strategy, 'selectors');
  assert.deepEqual(r.messages.map((x) => [x.role, x.text]), [['user', 'Hi'], ['assistant', 'Hello!']]);
});

test('finds replies by position when the class names are unknown, and skips the input box and footer', { skip }, () => {
  const r = run(`<html><head><title>Sorting - Claude</title></head><body><main>
    <div class="turn"><div data-testid="user-message"><p>Sort a list?</p></div><button>Edit</button>
      <div class="x"><p>Use <code>sorted()</code>.</p><pre><code class="language-python">sorted(a)
</code></pre></div></div>
    <div class="turn"><div data-testid="user-message"><p>And reverse?</p></div>
      <div class="x"><p>Pass <strong>reverse=True</strong>.</p><ul><li>a</li><li>b</li></ul></div></div>
    <div contenteditable="true"><p>draft text</p></div>
    <div>Claude can make mistakes. Please double-check responses.</div>
  </main></body></html>`);
  assert.equal(r.strategy, 'range');
  assert.equal(r.title, 'Sorting');
  assert.equal(r.messages.length, 4);
  assert.equal(r.messages[1].md, 'Use `sorted()`.\n\n```python\nsorted(a)\n```');
  assert.equal(r.messages[3].md, 'Pass **reverse=True**.\n\n- a\n- b');
  assert.ok(!r.messages.some((m) => /draft text|can make mistakes/.test(m.text)));
});

test('converts lists, headings, tables and links to Markdown', { skip }, () => {
  const r = run(`<main><div data-testid="user-message">q</div><div class="font-claude-response">
    <h2>Options</h2><ul><li>One<ul><li>Nested</li></ul></li></ul><ol><li>A</li><li>B</li></ol>
    <table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>
    <p>See <a href="https://docs.example.com">the docs</a>.</p></div></main>`);
  const md = r.messages[1].md;
  assert.match(md, /## Options/);
  assert.match(md, /- One\n  - Nested/);
  assert.match(md, /1\. A\n2\. B/);
  assert.match(md, /\| A \| B \|\n\| --- \| --- \|\n\| 1 \| 2 \|/);
  assert.match(md, /\[the docs\]\(https:\/\/docs\.example\.com\)/);
});

test('a page with no recognisable messages falls back to its text', { skip }, () => {
  const r = run('<main><p>Just some page text</p></main>');
  assert.equal(r.messages.length, 0);
  assert.equal(r.fallbackText, 'Just some page text');
});
