// File-name helpers for downloads. No Electron dependency.
const fs = require('fs');
const path = require('path');

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i; // names Windows will not accept

// A file name that is safe to create on Windows, macOS and Linux. Sites can send any text as a name.
function safeFileName(name) {
  let n = path.basename(String(name || '').replace(/\\/g, '/'));
  n = n.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  if (n.length > 180) {
    const ext = path.extname(n).slice(0, 20);
    n = n.slice(0, 180 - ext.length) + ext;
  }
  if (!n) n = 'download';
  if (RESERVED.test(n.split('.')[0])) n = `_${n}`;
  return n;
}

// dir/name, or dir/name (1).ext, (2) ... when that already exists. Never overwrites a file.
function uniquePath(dir, name, exists = fs.existsSync) {
  const ext = path.extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  let candidate = path.join(dir, name);
  for (let i = 1; exists(candidate); i += 1) candidate = path.join(dir, `${stem} (${i})${ext}`);
  return candidate;
}

module.exports = { safeFileName, uniquePath };
