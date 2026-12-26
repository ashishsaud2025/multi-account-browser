const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

test('leaving Compact after the hover timer fires cancels the open before its IPC reply', async (t) => {
  const dir = path.join(__dirname, '../src/renderer/sidebar');
  const { window } = new JSDOM(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), { runScripts: 'outside-only' });
  t.after(() => window.close());
  const calls = [];
  let hover;
  const schedule = window.setTimeout.bind(window);
  window.setTimeout = (fn, delay) => {
    if (delay === 150) { hover = fn; return 1; }
    return schedule(fn, delay);
  };
  window.api = {
    get: async () => ({ accounts: [], activeId: null, open: false, hoverOpen: true, sidebarStyle: 'compact', sidebarHoverGeneration: 7 }),
    setSidebar: (open) => calls.push(open), onState() {}, onFocusSearch() {}, onFocusAddress() {},
  };
  for (const script of window.document.scripts) {
    window.eval(script.src ? fs.readFileSync(path.join(dir, script.getAttribute('src')), 'utf8') : script.textContent);
  }
  await new Promise(setImmediate);
  window.document.getElementById('handle').dispatchEvent(new window.Event('mouseenter'));
  hover();
  assert.deepEqual(calls, [true]);
  window.document.documentElement.dispatchEvent(new window.Event('mouseleave'));
  assert.deepEqual(calls, [true, false]);
});
