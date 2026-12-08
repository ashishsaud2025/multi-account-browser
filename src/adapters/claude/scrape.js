(() => {
  // Page script for the Claude chat adapter.
  const USER = '[data-testid="user-message"]';
  const BOT = '.font-claude-response, .font-claude-message, [data-testid="assistant-message"], [data-is-streaming]';
  const SEL = USER + ', ' + BOT;
  const SKIP = new Set(['button', 'svg', 'style', 'script', 'noscript']);

  const wrap = (mark, t) => {
    const x = t.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return x[2] ? x[1] + mark + x[2] + mark + x[3] : t;
  };

  function conv(n, depth) {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent.replace(/\s+/g, ' ');
    if (n.nodeType !== Node.ELEMENT_NODE) return '';
    const tag = n.tagName.toLowerCase();
    if (SKIP.has(tag)) return '';
    const kids = (d = depth) => Array.from(n.childNodes).map((c) => conv(c, d)).join('');

    switch (tag) {
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
        return '\n\n' + '#'.repeat(Number(tag[1])) + ' ' + kids().trim() + '\n\n';
      case 'p':
        return '\n\n' + kids().trim() + '\n\n';
      case 'br':
        return '  \n';
      case 'strong': case 'b':
        return wrap('**', kids());
      case 'em': case 'i':
        return wrap('*', kids());
      case 'code':
        return n.closest('pre') ? n.textContent : '`' + n.textContent + '`';
      case 'pre': {
        const code = n.querySelector('code') || n;
        const lang = ((code.className || '').match(/language-([\w+-]+)/) || [])[1] || '';
        return '\n\n```' + lang + '\n' + code.textContent.replace(/\n$/, '') + '\n```\n\n';
      }
      case 'a': {
        const href = n.getAttribute('href');
        const text = kids();
        return href ? '[' + text + '](' + href + ')' : text;
      }
      case 'ul': case 'ol': {
        const ordered = tag === 'ol';
        const items = Array.from(n.children).filter((c) => c.tagName === 'LI');
        const lines = items.map((li, i) => {
          const body = Array.from(li.childNodes)
            .map((c) => conv(c, depth + 1)).join('')
            .trim().replace(/\n{2,}/g, '\n');
          return '  '.repeat(depth) + (ordered ? i + 1 + '. ' : '- ') + body;
        });
        return '\n' + lines.join('\n') + '\n';
      }
      case 'blockquote':
        return '\n\n' + kids().trim().split('\n').map((l) => '> ' + l).join('\n') + '\n\n';
      case 'hr':
        return '\n\n---\n\n';
      case 'table': {
        const rows = Array.from(n.querySelectorAll('tr')).map((tr) =>
          Array.from(tr.children).map((c) =>
            (c.innerText || c.textContent).trim().replace(/\|/g, '\\|').replace(/\n/g, ' ')));
        if (!rows.length) return '';
        const head = rows[0];
        return '\n\n| ' + head.join(' | ') + ' |\n| ' + head.map(() => '---').join(' | ') + ' |\n' +
          rows.slice(1).map((r) => '| ' + r.join(' | ') + ' |').join('\n') + '\n\n';
      }
      default:
        return kids();
    }
  }

  const outermost = (list, sel) => list.filter((n) => !n.parentElement.closest(sel));
  const NOISE = /^[ \t]*(claude (is ai and )?can make mistakes.*|please double-check.*)$/gim;
  const DROP = '[contenteditable], textarea, form, [role="textbox"], nav, aside, header, footer, button, svg, style, script, ' + USER;

  const tidy = (s) => s
    .replace(NOISE, '')
    .replace(/^[ \t]+$/gm, '')                              // whitespace-only lines
    .replace(/[ \t]+$/gm, (m) => (m.length === 2 ? m : '')) // trailing spaces (keep "  " line breaks)
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const users = outermost(Array.from(document.querySelectorAll(USER)), USER);
  const bots = outermost(Array.from(document.querySelectorAll(BOT)), BOT);

  let messages = [];
  let strategy = 'none';
  const debug = { users: users.length, bots: bots.length };

  if (bots.length >= Math.max(1, users.length - 1)) {
    // Strategy 1: the site marks Claude's replies with a recognisable selector
    strategy = 'selectors';
    const nodes = outermost(Array.from(document.querySelectorAll(SEL)), SEL);
    messages = nodes.map((n) => {
      const isUser = n.matches(USER);
      const text = (n.innerText || n.textContent || '').trim();
      return { role: isUser ? 'user' : 'assistant', text, md: isUser ? text : tidy(conv(n, 0)) || text };
    });
  } else if (users.length) {
    // Fallback: collect content between the user messages.
    strategy = 'range';
    const root = users[0].closest('main') || document.body;
    users.forEach((u, i) => {
      const ut = (u.innerText || u.textContent || '').trim();
      if (ut) messages.push({ role: 'user', text: ut, md: ut });

      const r = document.createRange();
      r.selectNodeContents(root);
      r.setStartAfter(u);
      if (users[i + 1]) r.setEndBefore(users[i + 1]);

      const box = document.createElement('div');
      box.appendChild(r.cloneContents());
      box.querySelectorAll(DROP).forEach((e) => e.remove());
      if (i === 0) {
        debug.firstReplyElements = [...new Set(Array.from(box.querySelectorAll('*')).slice(0, 60).map((e) =>
          e.tagName.toLowerCase() +
          (typeof e.className === 'string' && e.className.trim()
            ? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : '')))].slice(0, 20);
      }
      // attach off-screen so innerText keeps line breaks
      box.style.cssText = 'position:fixed;left:-99999px;top:0;width:800px';
      document.body.appendChild(box);
      const text = tidy(box.innerText || box.textContent || '');
      const md = tidy(conv(box, 0));
      box.remove();
      if (text) messages.push({ role: 'assistant', text, md: md || text });
    });
  }

  messages = messages.filter((m) => m.text);
  debug.strategy = strategy;
  debug.messages = messages.length;
  debug.replies = messages.filter((m) => m.role === 'assistant').length;

  const main = document.querySelector('main') || document.body;
  return {
    messages,
    strategy,
    debug,
    title: document.title.replace(/\s*[-–—|]\s*Claude\s*$/i, '').trim() || 'Claude chat',
    fallbackText: messages.length ? '' : (main.innerText || '').trim(),
  };
})()
