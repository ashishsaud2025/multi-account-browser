const $ = (id) => document.getElementById(id);
const input = $('historySearch');
const dialog = $('clearDialog');
const duration = $('duration');
const selection = $('clearHistoryOption');
const confirm = $('confirmClear');
let state;
let stateKey;
let clearRequested = false;
let clearing = false;

const dateFormatter = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const displayUrl = (url) => url.replace(/^https?:\/\/(?:www\.)?/i, '');

function text(tag, classes, value) {
  const el = document.createElement(tag);
  el.className = classes;
  if (value != null) el.textContent = value;
  return el;
}

function icon(name) {
  const el = text('span', 'ico');
  el.append(makeIcon(name));
  return el;
}

function makeEntry(entry, date) {
  const row = text('div', 'entry');
  const open = text('button', 'open-entry');
  open.type = 'button';
  open.title = `Open ${entry.url} in a new tab`;
  const time = text('time', 't-mono', timeFormatter.format(date));
  time.dateTime = date.toISOString();
  const search = entry.kind === 'search';
  const disc = text('span', search ? 'disc search' : entry.chat ? 'disc chat' : 'disc');
  disc.append(icon(search ? 'search' : entry.chat ? 'chat_bubble' : 'language'));
  const copy = text('span', 'copy');
  copy.append(text('span', 't-label-lg truncate', entry.title), text('span', 'url t-mono truncate', displayUrl(entry.url)));
  open.append(time, disc, copy);
  open.onclick = () => historyApi.open(entry.kind, entry.key);

  const remove = text('button', 'icon-btn close remove-entry');
  remove.type = 'button';
  remove.title = 'Remove from history';
  remove.setAttribute('aria-label', `Remove ${entry.title} from history`);
  remove.append(icon('close'));
  remove.onclick = async () => {
    showStatus();
    try {
      const next = await historyApi.remove(entry.kind, entry.key);
      const needsFocus = document.activeElement === remove;
      apply(next);
      if (needsFocus) input.focus();
    } catch { showStatus('Could not remove the history entry. Try again.'); }
  };
  row.append(open, remove);
  return row;
}

function render() {
  if (!state) return;
  const query = input.value.trim().toLowerCase();
  const urlQuery = displayUrl(query).replace(/^www\./, '');
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const days = new Map();
  for (const entry of state.entries) {
    const shown = displayUrl(entry.url).toLowerCase();
    if (query && !entry.title.toLowerCase().includes(query) && !shown.includes(query)
      && !(urlQuery && urlQuery !== query && shown.includes(urlQuery))) continue;
    const date = new Date(entry.visitedAt);
    if (!Number.isFinite(+date)) continue;
    const key = date.toDateString();
    let group = days.get(key);
    if (!group) {
      const name = key === today.toDateString() ? 'Today' : key === yesterday.toDateString() ? 'Yesterday' : '';
      const section = text('section', 'day');
      const heading = text('h2', 't-label-sm', (name ? `${name} — ` : '') + dateFormatter.format(date));
      heading.id = `day-${days.size}`;
      section.setAttribute('aria-labelledby', heading.id);
      const entries = text('div', 'entries');
      section.append(heading, entries);
      days.set(key, group = { section, entries });
    }
    group.entries.append(makeEntry(entry, date));
  }
  $('groups').replaceChildren(...Array.from(days.values(), ({ section }) => section));
  $('empty').hidden = days.size > 0;
  $('empty').textContent = state.entries.length ? 'No matching history entries.' : 'No browsing history for this account yet.';
  $('showClear').disabled = !state.entries.length;
}

function showStatus(message = '') {
  $('status').textContent = message;
  $('status').hidden = !message;
}

function apply(next) {
  if (!next) return;
  const key = JSON.stringify(next);
  if (key === stateKey) return;
  const first = !state;
  stateKey = key;
  state = next;
  document.body.style.setProperty('--account-color', state.account.badge);
  $('accountLabel').textContent = `${state.account.name} · Isolated history`;
  $('dialogAccount').textContent = state.account.name;
  $('clearScope').textContent = `Clears browsing history for ${state.account.name} only. Other accounts stay untouched.`;
  input.placeholder = `Filter ${state.account.name} history by page title or URL...`;
  if (first) duration.replaceChildren(...state.ranges.map(({ id, label }) => {
    const option = text('option', '', label);
    option.value = id;
    return option;
  }));
  render();
  if (clearRequested) showClear();
  else if (dialog.open) updateClear();
}

function updateClear() {
  const range = state.ranges.find(({ id }) => id === duration.value);
  const cutoff = range.ms === null ? -Infinity : Date.now() - range.ms;
  const count = state.entries.filter((entry) => entry.visitedAt >= cutoff).length;
  $('clearCount').textContent = `${count} saved ${count === 1 ? 'entry' : 'entries'} in this time range`;
  confirm.disabled = clearing || !selection.checked || !count;
}

function showClear() {
  if (!state) { clearRequested = true; return; }
  clearRequested = false;
  if (dialog.open) return;
  duration.value = 'hour';
  selection.checked = true;
  $('clearError').hidden = true;
  updateClear();
  dialog.showModal();
  $('cancelClear').focus();
}

function closeClear() {
  if (clearing || !dialog.open) return;
  dialog.close();
  ($('showClear').disabled ? input : $('showClear')).focus();
}

input.addEventListener('input', () => { showStatus(); render(); });
$('showClear').onclick = showClear;
$('closeDialog').onclick = closeClear;
$('cancelClear').onclick = closeClear;
duration.onchange = updateClear;
selection.onchange = updateClear;
confirm.onclick = async () => {
  if (!dialog.open || confirm.disabled) return;
  clearing = true;
  $('clearError').hidden = true;
  updateClear();
  try {
    const next = await historyApi.clear(duration.value);
    if (!next) return;
    apply(next);
    if (next.clearError) {
      $('clearError').textContent = next.clearError;
      $('clearError').hidden = false;
      return;
    }
    clearing = false;
    closeClear();
  } catch {
    $('clearError').textContent = 'Could not clear history. Try again.';
    $('clearError').hidden = false;
  } finally { clearing = false; updateClear(); }
};
dialog.addEventListener('cancel', (event) => { event.preventDefault(); closeClear(); });
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.isComposing) return;
  event.preventDefault();
  if (dialog.open) closeClear();
  else historyApi.close();
});

historyApi.onShowClear(showClear);
historyApi.onState?.(apply);
historyApi.get().then(apply).catch(() => { $('empty').textContent = 'Could not load history.'; });
