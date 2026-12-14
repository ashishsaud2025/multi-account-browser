const fs = require('node:fs');

const MAX_VISITS = 60;
const MAX_RESULTS = 5;

function historyUrl(input) {
  if (typeof input !== 'string' || input.length > 4096) return '';
  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    if (/^(?:www\.)?google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/.test(url.hostname) && url.pathname === '/search') return '';
    return url.href;
  } catch { return ''; }
}

function createRecentUrls(file, { now = Date.now } = {}) {
  const accounts = new Map();
  const cleanTitle = (title) => typeof title === 'string' ? title.trim().slice(0, 200) : '';
  try {
    for (const [id, list] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) {
      if (!Array.isArray(list)) continue;
      const rows = list.slice(0, MAX_VISITS).flatMap((row) => {
        const url = historyUrl(row?.url);
        return url && Number.isFinite(row.visitedAt) ? [{ url, title: cleanTitle(row.title), visitedAt: row.visitedAt }] : [];
      });
      if (rows.length) accounts.set(id, rows);
    }
  } catch { /* history may not have been created yet */ }

  function save() {
    try {
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(accounts)));
      fs.renameSync(`${file}.tmp`, file);
    } catch { /* keep this session's history usable if the disk write fails */ }
  }

  function record(id, entry) {
    const url = historyUrl(entry.url);
    if (!url) return;
    const rows = accounts.get(id) || [];
    const old = rows.find((row) => row.url === url);
    const row = { url, title: cleanTitle(entry.title) || old?.title || '', visitedAt: now() };
    accounts.set(id, [row, ...rows.filter((item) => item.url !== url)].slice(0, MAX_VISITS));
    save();
  }

  function retitle(id, entry) {
    const url = historyUrl(entry.url);
    const row = accounts.get(id)?.find((item) => item.url === url);
    const title = cleanTitle(entry.title);
    if (!row || !title || row.title === title) return;
    row.title = title;
    save();
  }

  function find(id, query) {
    const text = typeof query === 'string' ? query.trim().toLowerCase() : '';
    return (accounts.get(id) || [])
      .filter(({ url, title }) => url.toLowerCase().includes(text) || title.toLowerCase().includes(text))
      .slice(0, MAX_RESULTS).map((row) => ({ ...row }));
  }

  function removeAccount(id) { if (accounts.delete(id)) save(); }
  return { record, retitle, find, removeAccount };
}

module.exports = { createRecentUrls };
