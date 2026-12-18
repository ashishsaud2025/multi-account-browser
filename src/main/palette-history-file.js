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

  function save() {
    try {
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(accounts)), { mode: 0o600 });
      fs.renameSync(`${file}.tmp`, file);
    } catch { /* keep this session's history usable if the disk write fails */ }
  }

  function removeAccount(id) { if (accounts.delete(id)) save(); }

  function list(id) { return (accounts.get(id) || []).map((row) => ({ ...row })); }

  function removeMatching(id, matches) {
    const rows = accounts.get(id) || [];
    const remaining = rows.filter((row) => !matches(row));
    const removed = rows.length - remaining.length;
    if (removed) {
      if (remaining.length) accounts.set(id, remaining);
      else accounts.delete(id);
      save();
    }
    return removed;
  }

  return { accounts, save, removeAccount, list, removeMatching };
}

module.exports = { loadHistoryFile, MAX_ENTRIES, MAX_RESULTS };
