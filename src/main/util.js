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

// Badge colours offered in the edit card. Accounts without a chosen colour get one of these, based on their id.
const BADGE_COLORS = ['#1D4ED8', '#006591', '#B45309', '#15803D', '#BA1A1A'];

function badgeColor(account) {
  if (account.color) return account.color;
  let h = 0;
  for (const c of account.id) h = (h * 31 + c.charCodeAt(0)) % 997;
  return BADGE_COLORS[h % BADGE_COLORS.length];
}

module.exports = { newId, sleep, label, firstGrapheme, badgeColor, BADGE_COLORS };
