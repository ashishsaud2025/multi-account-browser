const fs = require('node:fs');

const MAX_ENTRIES = 60;
const MAX_RESULTS = 5;

// Validate rows before loading each history file.
function loadHistoryFile(file, clean) {
  const accounts = new Map();
  try {
    for (const [id, list] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) {
      if (!Array.isArray(list)) continue;
      const rows = list.slice(0, MAX_ENTRIES).map(clean).filter(Boolean);
      if (rows.length) accounts.set(id, rows);
    }
  } catch { /* history may not have been created yet */ }

  function save(data = accounts) {
    try {
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(data)), { mode: 0o600 });
      fs.renameSync(`${file}.tmp`, file);
      return true;
    } catch { return false; }
  }

  function removeAccount(id) { if (accounts.delete(id)) save(); }

  function list(id) { return (accounts.get(id) || []).map((row) => ({ ...row })); }

  function removeMatching(id, matches) {
    const rows = accounts.get(id) || [];
    const remaining = rows.filter((row) => !matches(row));
    const removed = rows.length - remaining.length;
    if (removed) {
      const next = new Map(accounts);
      if (remaining.length) next.set(id, remaining);
      else next.delete(id);
      // Don't hide entries from explicit deletion until the change is saved.
      if (!save(next)) throw new Error('Could not save history.');
      if (remaining.length) accounts.set(id, remaining);
      else accounts.delete(id);
    }
    return removed;
  }

  return { accounts, save, removeAccount, list, removeMatching };
}

module.exports = { loadHistoryFile, MAX_ENTRIES, MAX_RESULTS };
