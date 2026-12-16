const $ = (id) => document.getElementById(id);
const input = $('destination');
const suggestions = $('suggestions');
const chooser = $('chooser');
const accountChoices = $('accountChoices');
const otherAccount = $('otherAccount');
let account;
let rows = [];
let selected = 0;
let historyVersion = 0;
let historyRows = [];
let googleRows = [];
let liveSuggestions = false;
let lookupVersion = 0;
let lookupTimer;

function span(classes, text) {
  const el = document.createElement('span');
  el.className = classes;
  if (text) el.textContent = text;
  return el;
}

function setStatus(message = '') {
  $('status').textContent = message;
  $('status').hidden = !message;
}

async function perform(operation) {
  setStatus();
  try {
    const result = await operation();
    if (result?.ok === false) setStatus(result.message);
  } catch {
    setStatus('Could not open the tab. Try again.');
  }
}

function submitInput() {
  if (input.value.trim()) perform(() => newTabApi.submit(input.value.trim()));
  else {
    setStatus('Enter a website address or a Google search.');
    input.focus();
  }
}

function toggleChooser(open) {
  chooser.hidden = !open;
  suggestions.hidden = open;
  input.setAttribute('aria-expanded', String(!open));
  otherAccount.setAttribute('aria-expanded', String(open));
  setStatus();
  (open ? accountChoices.firstElementChild : otherAccount)?.focus();
}

function initQuickActions({ claude, otherAccounts }) {
  $('quickActions').hidden = false;
  $('claudeAction').hidden = !claude;
  otherAccount.hidden = otherAccounts.length === 0;
  accountChoices.replaceChildren(...otherAccounts.map((target) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'account-choice t-label-lg';
    const dot = span('dot');
    dot.style.setProperty('--badge', target.badge);
    option.append(dot, span('truncate', target.name));
    option.onclick = () => perform(() => newTabApi.runAction('other-account', { accountId: target.id, text: input.value }));
    return option;
  }));
}

function renderRows(preserveSelection = false) {
  const previous = preserveSelection ? rows[selected]?.id : '';
  rows = [{
    id: 'open', title: 'Search Google or open URL', detail: account ? `Opens in a new tab inside ${account.name}` : '',
    icon: 'language', badge: 'Enter', activate: submitInput,
  }, ...historyRows, ...googleRows];
  suggestions.replaceChildren(...rows.map((row) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'suggestion';
    button.id = `row-${row.id}`;
    button.tabIndex = -1;
    button.setAttribute('role', 'option');
    const disc = span('disc');
    const icon = span('ico');
    icon.setAttribute('aria-hidden', 'true');
    icon.append(makeIcon(row.icon));
    disc.append(icon);
    const copy = span('copy');
    copy.append(span('t-label-lg truncate', row.title), span('detail t-body-sm truncate', row.detail));
    button.append(disc, copy);
    if (row.badge) button.append(span('key t-mono', row.badge));
    button.onclick = row.activate;
    return button;
  }));
  selectRow(Math.max(0, rows.findIndex((row) => row.id === previous)));
}

async function refreshHistory() {
  const version = ++historyVersion;
  historyRows = [];
  renderRows();
  try {
    const history = await newTabApi.history(input.value);
    if (version !== historyVersion || !history) return;
    const urls = history.urls.map(({ url, title, visitedAt }, i) => ({
      id: `url-${i}`, title: title || url, detail: url, icon: 'language', badge: fmt.ago(visitedAt), time: visitedAt,
      activate: () => perform(() => newTabApi.submit(url)),
    }));
    const searches = (history.searches || []).map(({ query, searchedAt }, i) => ({
      id: `search-${i}`, title: query, detail: 'Past search · Google', icon: 'search', badge: 'History', time: searchedAt,
      activate: () => perform(() => newTabApi.search(query)),
    }));
    historyRows = [...urls, ...searches].sort((a, b) => b.time - a.time);
    renderRows(true);
  } catch { /* a history lookup does not block a typed destination */ }
}

function stopLookup() {
  clearTimeout(lookupTimer);
  lookupVersion += 1;
  googleRows = [];
  newTabApi.cancelSuggestions?.().catch(() => {});
}

function refreshLiveSuggestions() {
  stopLookup();
  const text = input.value.trim();
  if (!liveSuggestions || text.length < 2) return;
  const version = lookupVersion;
  lookupTimer = setTimeout(async () => {
    try {
      const matches = await newTabApi.suggest(text);
      if (version !== lookupVersion) return;
      googleRows = matches.map((query, i) => ({
        id: `google-${i}`, title: query, detail: 'Google suggestion', icon: 'search', badge: 'Suggest',
        activate: () => perform(() => newTabApi.search(query)),
      }));
      renderRows(true);
    } catch { /* local history and direct entry still work */ }
  }, 300);
}

function applySuggestionsSetting(value) {
  liveSuggestions = value === true;
  const notice = $('suggestionsNotice');
  notice.textContent = liveSuggestions ? 'Live suggestions send partial search text to Google.'
    : 'Live suggestions are off. Enable them in Settings to send partial search text to Google.';
  notice.hidden = false;
  refreshLiveSuggestions();
  renderRows(true);
}

function selectRow(index, scroll = false) {
  if (!rows.length) return;
  selected = (index + rows.length) % rows.length;
  [...suggestions.children].forEach((option, i) => option.setAttribute('aria-selected', i === selected));
  const row = suggestions.children[selected];
  input.setAttribute('aria-activedescendant', row.id);
  if (scroll) row.scrollIntoView?.({ block: 'nearest' });
}

const scrim = $('scrim');
let scrimGesture = false;
scrim.addEventListener('pointerdown', (e) => { scrimGesture = e.button === 0 && e.target === scrim; });
scrim.addEventListener('pointerup', (e) => { scrimGesture = scrimGesture && e.target === scrim; });
scrim.addEventListener('pointercancel', () => { scrimGesture = false; });
scrim.onclick = (e) => {
  if (scrimGesture && e.target === scrim) newTabApi.cancel();
  scrimGesture = false;
};
$('cancel').onclick = () => newTabApi.cancel();
$('claudeAction').onclick = () => perform(() => newTabApi.runAction('claude'));
$('homeAction').onclick = () => perform(() => newTabApi.runAction('home'));
otherAccount.onclick = () => toggleChooser(chooser.hidden);
$('backToPalette').onclick = () => toggleChooser(false);
accountChoices.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const buttons = [...accountChoices.children];
  const i = buttons.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
});
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (chooser.hidden) newTabApi.cancel();
    else toggleChooser(false);
  } else if (e.key === 'Tab') {
    const tabbable = [...document.querySelectorAll('input, button')].filter((el) => el.tabIndex >= 0 && !el.disabled && !el.closest('[hidden]'));
    const first = tabbable[0];
    const last = tabbable.at(-1);
    if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  }
});
input.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229 || !chooser.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    selectRow(selected + (e.key === 'ArrowDown' ? 1 : -1), true);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    rows[selected]?.activate();
  }
});
input.addEventListener('input', (e) => {
  setStatus();
  if (e.isComposing) { stopLookup(); renderRows(); return; }
  refreshLiveSuggestions();
  refreshHistory();
});
input.addEventListener('compositionend', () => { refreshLiveSuggestions(); refreshHistory(); });

renderRows();
input.focus();
let settingReceived = false;
newTabApi.onSuggestionsSetting?.((value) => {
  settingReceived = true;
  applySuggestionsSetting(value);
});
newTabApi.get().then((state) => {
  if (!state) return;
  account = state.account;
  $('accountName').textContent = account.name;
  $('accountChip').style.setProperty('--badge', account.badge);
  $('accountChip').hidden = false;
  if (state.quickActions) initQuickActions(state.quickActions);
  if (!settingReceived) applySuggestionsSetting(state.googleSuggestions);
  refreshHistory();
});
