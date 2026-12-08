// Load first to migrate user data and set the browser identity.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

// Keep saved accounts and logins from the earlier "claude-switcher" build
try {
  const legacy = path.join(app.getPath('appData'), 'claude-switcher');
  const current = app.getPath('userData');
  if (!fs.existsSync(path.join(current, 'accounts.json')) && fs.existsSync(path.join(legacy, 'accounts.json'))) {
    app.setPath('userData', legacy);
  }
} catch { /* ignore */ }

// Remove Electron and app tokens from the user agent.
try {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const name = app.getName();
  let ua = app.userAgentFallback.replace(/\sElectron\/\S+/, '');
  [name, name.replace(/\s+/g, '-'), name.replace(/\s+/g, '')].forEach((v) => {
    ua = ua.replace(new RegExp('\\s' + esc(v) + '\\/\\S+'), '');
  });
  app.userAgentFallback = ua;
} catch { /* ignore */ }
