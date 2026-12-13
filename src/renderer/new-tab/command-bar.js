const $ = (id) => document.getElementById(id);
const input = $('destination');
const suggestions = $('suggestions');
let account;
let rows = [];
let selected = 0;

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

function submitInput() {
  if (input.value.trim()) newTabApi.submit(input.value.trim());
  else {
    setStatus('Enter a website address or a Google search.');
    input.focus();
  }
}

function renderRows(extra = []) {
  rows = [{
    id: 'open', title: 'Search Google or open URL', detail: account ? `Opens in a new tab inside ${account.name}` : '',
    icon: 'language', badge: 'Enter', activate: submitInput,
  }, ...extra];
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
  selectRow(0);
}

function selectRow(index, scroll = false) {
  if (!rows.length) return;
  selected = (index + rows.length) % rows.length;
  [...suggestions.children].forEach((option, i) => option.setAttribute('aria-selected', i === selected));
  const row = suggestions.children[selected];
  input.setAttribute('aria-activedescendant', row.id);
  if (scroll) row.scrollIntoView?.({ block: 'nearest' });
}

$('scrim').onclick = (e) => { if (e.target === e.currentTarget) newTabApi.cancel(); };
$('cancel').onclick = () => newTabApi.cancel();
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    newTabApi.cancel();
  }
});
input.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    selectRow(selected + (e.key === 'ArrowDown' ? 1 : -1), true);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    rows[selected]?.activate();
  }
});
input.addEventListener('input', () => setStatus());

renderRows();
input.focus();
newTabApi.get().then((state) => {
  if (!state) return;
  account = state.account;
  $('accountName').textContent = account.name;
  $('accountChip').style.setProperty('--badge', account.badge);
  $('accountChip').hidden = false;
  renderRows();
});
