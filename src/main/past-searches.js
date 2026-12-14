const { loadHistoryFile, MAX_ENTRIES, MAX_RESULTS } = require('./palette-history-file');

const normalize = (text) => typeof text === 'string' ? text.trim() : '';

function createPastSearches(file, { now = Date.now } = {}) {
  const { accounts, save, removeAccount } = loadHistoryFile(file, (row) => {
    const query = normalize(row?.query);
    if (query && query.length <= 4096 && Number.isFinite(row.searchedAt)) return { query, searchedAt: row.searchedAt };
  });

  function record(id, input) {
    const query = normalize(input);
    if (!query || query.length > 4096) return;
    const rows = accounts.get(id) || [];
    const lower = query.toLowerCase();
    const deduped = rows.filter((row) => row.query.toLowerCase() !== lower);
    accounts.set(id, [{ query, searchedAt: now() }, ...deduped].slice(0, MAX_ENTRIES));
    save();
  }

  function find(id, input) {
    const query = normalize(input).toLowerCase();
    return (accounts.get(id) || []).filter((row) => row.query.toLowerCase().includes(query))
      .slice(0, MAX_RESULTS).map((row) => ({ ...row }));
  }

  return { record, find, removeAccount };
}

module.exports = { createPastSearches };
