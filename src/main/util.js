// Shared account, label, and ID helpers.
const crypto = require('crypto');

const newId = () => crypto.randomBytes(6).toString('hex');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Account name with its optional emoji in front
const label = (account) => (account.emoji ? `${account.emoji} ` : '') + account.name;

// First user-perceived character, so multi-part emoji (flags, family) stay whole
function firstGrapheme(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return [...seg.segment(s)][0].segment;
}

module.exports = { newId, sleep, label, firstGrapheme };
