const { loadHistoryFile, MAX_ENTRIES, MAX_RESULTS } = require('./palette-history-file');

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
  const cleanTitle = (title) => typeof title === 'string' ? title.trim().slice(0, 200) : '';
  const { accounts, save, removeAccount, list, removeMatching } = loadHistoryFile(file, (row) => {
    const url = historyUrl(row?.url);
    if (url && Number.isFinite(row.visitedAt)) return { url, title: cleanTitle(row.title), visitedAt: row.visitedAt };
  });

  function record(id, entry) {
    const url = historyUrl(entry.url);
    if (!url) return;
    const rows = accounts.get(id) || [];
    const old = rows.find((row) => row.url === url);
    const row = { url, title: cleanTitle(entry.title) || old?.title || '', visitedAt: now() };
    accounts.set(id, [row, ...rows.filter((item) => item.url !== url)].slice(0, MAX_ENTRIES));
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

  const remove = (id, url) => removeMatching(id, (row) => row.url === url) > 0;
  const clearSince = (id, cutoff) => removeMatching(id, (row) => row.visitedAt >= cutoff);
  return { record, retitle, find, list, remove, clearSince, removeAccount };
}

module.exports = { createRecentUrls };
