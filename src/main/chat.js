// Read a conversation and format it as text or Markdown.
// Site-specific selectors come from the adapter.
const fs = require('fs');
const { sleep } = require('./util');

// Find the conversation scroller and save it on window.__cs.
const findScroller = (userSelector) => `(() => {
  const u = document.querySelector(${JSON.stringify(userSelector)});
  let n = u ? u.parentElement : null;
  while (n && n !== document.body && n !== document.documentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 5) {
      window.__cs = n;
      return { ok: true, top: n.scrollTop, height: n.scrollHeight };
    }
    n = n.parentElement;
  }
  const s = document.scrollingElement;
  if (s && s.scrollHeight > s.clientHeight + 5) {
    window.__cs = s;
    return { ok: true, top: s.scrollTop, height: s.scrollHeight };
  }
  return { ok: false };
})()`;
const SCROLL_TOP = '(() => { const s = window.__cs; s.scrollTop = 0; return s.scrollHeight; })()';
const STEP_DOWN = `(() => {
  const s = window.__cs; const b = s.scrollTop;
  s.scrollTop = b + s.clientHeight * 0.6;
  return { moved: s.scrollTop !== b, atEnd: s.scrollTop + s.clientHeight >= s.scrollHeight - 2 };
})()`;

const idOf = (m) => `${m.role}|${m.text.length}|${m.text.slice(0, 200)}`;

// Merge one on-screen snapshot into the running list, keeping chat order
function mergeMessages(all, ids, snapshot, firstPass) {
  let last = -1;
  for (const m of snapshot) {
    const id = idOf(m);
    if (ids.has(id)) {
      last = all.findIndex((x) => idOf(x) === id);
    } else {
      ids.add(id);
      if (last === -1 && all.length && !firstPass) {
        all.push(m);
        last = all.length - 1;
      } else {
        all.splice(last + 1, 0, m);
        last += 1;
      }
    }
  }
}

// Load older messages, then collect each mounted batch from top to bottom.
// `wc` is the page, `adapter` provides selectors, and `onStart` runs before scrolling.
async function readFullChat(wc, adapter, { onStart } = {}) {
  if (!wc) return null;
  const run = (code) => wc.executeJavaScript(code);
  try {
    const script = fs.readFileSync(adapter.scriptPath, 'utf8');
    const first = await run(script); // what is on screen right now
    const found = await run(findScroller(adapter.userSelector));
    if (!found || !found.ok) return first;

    if (onStart) onStart();
    const offsetFromBottom = found.height - found.top;

    // 1. scroll up until no older messages load
    let prev = -1;
    let same = 0;
    for (let i = 0; i < 60 && same < 2; i++) {
      const h = await run(SCROLL_TOP);
      await sleep(350);
      same = h === prev ? same + 1 : 0;
      prev = h;
    }

    // 2. walk down one screen at a time, collecting what is mounted
    const all = [];
    const ids = new Set();
    let snap = first;
    let atEnd = false;
    for (let i = 0; i < 400 && !atEnd; i++) {
      snap = await run(script);
      mergeMessages(all, ids, snap.messages, i === 0);
      const st = await run(STEP_DOWN);
      atEnd = st.atEnd || !st.moved;
      await sleep(250);
    }
    snap = await run(script);
    mergeMessages(all, ids, snap.messages, false);

    // 3. put the scroll position back
    await run(`(() => { const s = window.__cs; s.scrollTop = s.scrollHeight - ${Number(offsetFromBottom)}; })()`);

    const debug = {
      ...snap.debug,
      messagesOnScreenAtStart: first.messages.length,
      messages: all.length,
      replies: all.filter((x) => x.role === 'assistant').length,
    };
    return { ...snap, messages: all, debug, fallbackText: all.length ? '' : snap.fallbackText };
  } catch {
    return null;
  }
}

const roleName = (m) => (m.role === 'user' ? 'You' : 'Assistant');

const asText = (msgs) => msgs.map((m) => `${roleName(m)}:\n${m.text}`).join('\n\n---\n\n');

const asMarkdown = (chat) =>
  `# ${chat.title}\n\n` +
  (chat.messages.length
    ? chat.messages.map((m) => `## ${roleName(m)}\n\n${m.md}`).join('\n\n---\n\n')
    : chat.fallbackText) + '\n';

const lastReply = (msgs) => [...msgs].reverse().find((m) => m.role === 'assistant') || null;

const safeName = (s) =>
  String(s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().slice(0, 80) || 'chat';

module.exports = { readFullChat, mergeMessages, asText, asMarkdown, lastReply, safeName };
