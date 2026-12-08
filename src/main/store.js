// Reads and writes accounts.json (accounts, active account, settings).
const fs = require('fs');
const { newId } = require('./util');
const { DEFAULT_SETTINGS } = require('./config');

function normalizeAccount(a) {
  return {
    id: a.id,
    name: a.name || 'Account',
    // accounts saved by the earliest build had no start page and were all claude.ai
    url: typeof a.url === 'string' ? a.url : 'https://claude.ai',
    color: a.color || '',
    emoji: a.emoji || '',
    zoom: a.zoom || 1,
  };
}

// Missing or invalid data uses the default account and settings.
function loadData(file) {
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch { /* first run, or unreadable: start fresh */ }

  let accounts = Array.isArray(raw.accounts)
    ? raw.accounts.filter((a) => a && a.id).map(normalizeAccount)
    : [];
  if (!accounts.length) {
    accounts = [{ id: newId(), name: 'Account 1', url: '', color: '', emoji: '', zoom: 1 }];
  }

  const activeId = accounts.some((a) => a.id === raw.activeId) ? raw.activeId : accounts[0].id;
  const settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
  return { accounts, activeId, settings };
}

function saveData(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

module.exports = { loadData, saveData, normalizeAccount };
