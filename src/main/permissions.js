// Ask before granting camera, microphone, or location access. Other permissions are denied
// unless they appear in ALWAYS_OK.
const { session, dialog } = require('electron');

const ALWAYS_OK = ['clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'notifications'];

// Configure permission handlers for one account.
//   partitionOf(id)    -> the session partition name for an account
//   getWindow()        -> the main window, used to parent the dialog
//   getAccountName(id) -> shown in the dialog
function createPermissions({ partitionOf, getWindow, getAccountName }) {
  const ready = new Set();
  const decisions = new Map(); // "accountId|origin|permission" -> true/false

  return function setupSession(id) {
    if (ready.has(id)) return;
    ready.add(id);
    const ses = session.fromPartition(partitionOf(id));

    ses.setPermissionRequestHandler(async (_wc, permission, callback, details) => {
      if (ALWAYS_OK.includes(permission)) return callback(true);

      if (permission === 'media' || permission === 'geolocation') {
        let origin = 'This site';
        try { origin = new URL(details.requestingUrl).origin; } catch { /* keep default */ }
        const key = `${id}|${origin}|${permission}`;
        if (decisions.has(key)) return callback(decisions.get(key));

        const what = permission === 'media' ? 'use your camera or microphone' : 'see your location';
        const { response } = await dialog.showMessageBox(getWindow(), {
          type: 'question',
          buttons: ['Allow', 'Block'],
          defaultId: 1,
          cancelId: 1,
          message: `Allow ${origin} to ${what}?`,
          detail: `Account: ${getAccountName(id) || ''}. You will be asked once per site until you restart the app.`,
        });
        decisions.set(key, response === 0);
        return callback(response === 0);
      }
      return callback(false);
    });

    ses.setPermissionCheckHandler((_wc, permission, origin) =>
      ALWAYS_OK.includes(permission) || decisions.get(`${id}|${origin}|${permission}`) === true);
  };
}

module.exports = { createPermissions, ALWAYS_OK };
