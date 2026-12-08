// Handles download progress, controls, and saved history.
// The main process supplies sessions and DownloadItem events.
const fs = require('fs');
const path = require('path');
const { newId } = require('./util');
const { safeFileName, uniquePath } = require('./files');
const { isHttp } = require('./tabs');

const HISTORY_MAX = 50;
const UPDATE_MS = 250; // progress updates are batched to about four a second

// opts:
//   dir()                 download folder (called for each download, so a change applies at once)
//   ask()                 true: let Electron show its own "Save as" dialog instead of saving straight to dir()
//   accountName(id)       current name of an account, or '' when it no longer exists
//   historyFile           where finished downloads are remembered
//   onChange(snapshot)    called when anything changed (batched while progress is flowing)
//   onStart(item), onDone(item)   called with a download as the UI sees it
//   exists, now           replaceable for tests
function createDownloads(opts) {
  const {
    dir, ask, accountName, historyFile, onChange = () => {}, onStart = () => {}, onDone = () => {},
    exists = fs.existsSync, now = Date.now,
  } = opts;

  let records = [];            // newest first
  const live = new Map();      // id -> Electron DownloadItem, only while the download is running
  const sessions = new Map();  // account id -> session (needed to retry)
  let timer = null;

  function view(r) {
    const progressing = r.state === 'progressing';
    const speed = progressing && !r.paused ? Math.round(r.speed) : 0;
    return {
      id: r.id,
      name: r.name,
      state: r.state,                  // progressing | interrupted | completed | cancelled | failed
      paused: r.paused,
      resumable: r.resumable,
      received: r.received,
      total: r.total,
      speed,
      eta: speed > 0 && r.total > 0 ? Math.max(0, (r.total - r.received) / speed) : null,
      percent: r.total > 0 ? Math.min(100, Math.floor((r.received / r.total) * 100)) : null,
      account: accountName(r.accountId) || r.accountName || '',
      finishedAt: r.finishedAt,
      missing: r.state === 'completed' && Boolean(r.path) && !exists(r.path),
    };
  }

  const running = () => records.filter((r) => live.has(r.id));

  function snapshot() {
    const active = running();
    const known = active.filter((r) => r.total > 0);
    const total = known.reduce((n, r) => n + r.total, 0);
    const got = known.reduce((n, r) => n + Math.min(r.received, r.total), 0);
    return {
      items: records.map(view),
      active: active.length,
      // one number for the tab strip, only when every running download knows its size
      percent: active.length && known.length === active.length && total > 0 ? Math.floor((got / total) * 100) : null,
    };
  }

  function emit(immediately = false) {
    if (immediately) {
      clearTimeout(timer);
      timer = null;
      onChange(snapshot());
    } else if (!timer) {
      timer = setTimeout(() => { timer = null; onChange(snapshot()); }, UPDATE_MS);
    }
  }

  function persist() {
    if (!historyFile) return;
    const keep = records.filter((r) => !live.has(r.id) && ['completed', 'cancelled', 'failed'].includes(r.state));
    const data = keep.slice(0, HISTORY_MAX).map((r) => ({
      id: r.id, name: r.name, path: r.path, url: r.url, accountId: r.accountId, accountName: r.accountName,
      state: r.state, received: r.received, total: r.total, finishedAt: r.finishedAt,
    }));
    try { fs.writeFileSync(historyFile, JSON.stringify(data)); } catch { /* history is a convenience */ }
  }

  function load() {
    if (!historyFile) return;
    let raw = [];
    try { raw = JSON.parse(fs.readFileSync(historyFile, 'utf8')); } catch { /* none yet, or unreadable */ }
    if (!Array.isArray(raw)) return;
    records = raw
      .filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string' && ['completed', 'cancelled', 'failed'].includes(d.state))
      .slice(0, HISTORY_MAX)
      .map((d) => ({
        id: d.id, name: d.name, path: typeof d.path === 'string' ? d.path : '', url: typeof d.url === 'string' ? d.url : '',
        accountId: String(d.accountId || ''), accountName: String(d.accountName || ''), state: d.state,
        paused: false, resumable: false, received: Number(d.received) || 0, total: Number(d.total) || 0,
        speed: 0, finishedAt: Number(d.finishedAt) || 0,
      }));
  }

  function trim() {
    const finished = records.filter((r) => !live.has(r.id));
    if (finished.length <= HISTORY_MAX) return;
    const drop = new Set(finished.slice(HISTORY_MAX).map((r) => r.id));
    records = records.filter((r) => !drop.has(r.id));
  }

  function handle(item, accountId) {
    const r = {
      id: newId(),
      name: safeFileName(item.getFilename()),
      path: '',
      url: item.getURL(),
      accountId,
      accountName: accountName(accountId) || '',
      state: 'progressing',
      paused: false,
      resumable: false,
      received: 0,
      total: Math.max(0, item.getTotalBytes()),
      speed: 0,
      finishedAt: 0,
      sampleAt: now(),
      sampleBytes: 0,
    };

    if (!ask()) {
      // straight to the download folder, never overwriting an existing file
      try {
        const folder = dir();
        fs.mkdirSync(folder, { recursive: true });
        r.path = uniquePath(folder, r.name, exists);
        item.setSavePath(r.path);
      } catch { /* Electron then asks where to save */ }
    }

    records.unshift(r);
    live.set(r.id, item);

    item.on('updated', (_e, state) => {
      r.total = Math.max(0, item.getTotalBytes());
      r.received = item.getReceivedBytes();
      const t = now();
      const seconds = (t - r.sampleAt) / 1000;
      if (seconds >= 0.5) { // smooth the speed so the time left does not jump around
        const instant = (r.received - r.sampleBytes) / seconds;
        r.speed = r.speed ? r.speed * 0.6 + instant * 0.4 : instant;
        r.sampleAt = t;
        r.sampleBytes = r.received;
      }
      if (state === 'interrupted') {
        r.state = 'interrupted';
        r.resumable = item.canResume();
        r.speed = 0;
      } else {
        r.state = 'progressing';
        r.paused = item.isPaused();
      }
      if (!r.path && item.getSavePath()) r.path = item.getSavePath();
      emit();
    });

    item.once('done', (_e, state) => {
      live.delete(r.id);
      r.path = item.getSavePath() || r.path;
      if (r.path) r.name = path.basename(r.path); // the user may have renamed it in the Save dialog
      r.received = state === 'completed' ? (item.getReceivedBytes() || r.total) : item.getReceivedBytes();
      if (state === 'completed' && r.received) r.total = r.received;
      r.finishedAt = now();
      r.speed = 0;
      r.paused = false;
      r.resumable = false;

      if (state === 'cancelled' && !r.path) {
        // closed the Save dialog without choosing a place: nothing was downloaded, so leave no trace
        records = records.filter((x) => x.id !== r.id);
        emit(true);
        return;
      }
      r.state = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'failed';
      trim();
      persist();
      emit(true);
      onDone(view(r));
    });

    emit(true);
    onStart(view(r));
  }

  function attach(ses, accountId) {
    sessions.set(accountId, ses);
    ses.on('will-download', (_e, item) => handle(item, accountId));
  }

  const find = (id) => records.find((r) => r.id === id);

  function togglePause(id) {
    const item = live.get(id);
    if (!item) return;
    if (item.isPaused() || find(id).state === 'interrupted') {
      if (item.canResume()) item.resume();
    } else {
      item.pause();
    }
    const r = find(id);
    r.paused = item.isPaused();
    if (!r.paused && r.state === 'interrupted') r.state = 'progressing';
    emit(true);
  }

  function cancel(id) {
    live.get(id)?.cancel(); // 'done' follows with the state "cancelled"
  }

  // Retry the original HTTP or HTTPS address.
  function retry(id) {
    const r = find(id);
    const ses = r && sessions.get(r.accountId);
    if (!r || live.has(id) || !ses || !isHttp(r.url) || r.state === 'completed') return false;
    records = records.filter((x) => x.id !== id);
    persist();
    ses.downloadURL(r.url);
    return true;
  }

  function remove(id) {
    if (live.has(id)) return;
    records = records.filter((r) => r.id !== id);
    persist();
    emit(true);
  }

  // Removes everything that is no longer running
  function clearFinished() {
    records = records.filter((r) => live.has(r.id));
    persist();
    emit(true);
  }

  const pathOf = (id) => find(id)?.path || '';

  return { attach, load, snapshot, togglePause, cancel, retry, remove, clearFinished, pathOf, activeCount: () => live.size };
}

module.exports = { createDownloads, HISTORY_MAX };
