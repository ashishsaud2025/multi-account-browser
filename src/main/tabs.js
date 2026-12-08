// Tab state for one account.
//
// An account owns:  tabs: [{ id, url, title }]   and   activeTab: <tab id>
//   url    last http(s) address of the tab, or '' for the account's start page
//   title  last page title (shown in the tab strip until the page has loaded again)
const { newId } = require('./util');

const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);

function makeTab(url = '') {
  return { id: newId(), url: isHttp(url) ? url : '', title: '' };
}

// Cleans tabs read from disk. Always returns at least one tab and a valid active tab.
function normalizeTabs(rawTabs, rawActive) {
  let tabs = Array.isArray(rawTabs)
    ? rawTabs
      .filter((t) => t && typeof t.id === 'string' && t.id)
      .map((t) => ({
        id: t.id,
        url: isHttp(t.url) ? t.url : '',
        title: typeof t.title === 'string' ? t.title.slice(0, 200) : '',
      }))
    : [];
  const seen = new Set();
  tabs = tabs.filter((t) => (seen.has(t.id) ? false : seen.add(t.id)));
  if (!tabs.length) tabs = [makeTab('')];
  const activeTab = tabs.some((t) => t.id === rawActive) ? rawActive : tabs[0].id;
  return { tabs, activeTab };
}

const tabById = (acc, id) => acc.tabs.find((t) => t.id === id);
const activeTabOf = (acc) => tabById(acc, acc.activeTab) || acc.tabs[0];

// Adds a tab right after `afterId` (or at the end). Returns the new tab.
function addTab(acc, url = '', afterId = null) {
  const tab = makeTab(url);
  const i = afterId ? acc.tabs.findIndex((t) => t.id === afterId) : -1;
  acc.tabs.splice(i >= 0 ? i + 1 : acc.tabs.length, 0, tab);
  return tab;
}

// Works out what closing a tab should do, without changing anything.
//   { kind: 'none' }                     no such tab
//   { kind: 'reset' }                    it is the only tab: keep it, send it back to the start page
//   { kind: 'remove', next: <tab id> }   remove it; `next` is the tab to show afterwards
// Closing the active tab selects the right neighbor, or the left one if it was last.
function planClose(acc, tabId) {
  const i = acc.tabs.findIndex((t) => t.id === tabId);
  if (i < 0) return { kind: 'none' };
  if (acc.tabs.length === 1) return { kind: 'reset' };
  if (tabId !== acc.activeTab) return { kind: 'remove', next: acc.activeTab };
  const neighbour = acc.tabs[i + 1] || acc.tabs[i - 1];
  return { kind: 'remove', next: neighbour.id };
}

// The tab before (-1) or after (+1) the active one, wrapping around.
function cycle(acc, dir) {
  const n = acc.tabs.length;
  const i = Math.max(0, acc.tabs.findIndex((t) => t.id === acc.activeTab));
  return acc.tabs[(i + dir + n) % n].id;
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// What a tab is called in the strip and the sidebar
function tabLabel(tab) {
  return (tab.title || '').trim() || hostOf(tab.url) || 'New tab';
}

module.exports = { makeTab, normalizeTabs, tabById, activeTabOf, addTab, planClose, cycle, tabLabel, hostOf, isHttp };
