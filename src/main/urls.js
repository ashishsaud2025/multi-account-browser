// Turns what the person typed into an http(s) address.
// With allowSearch, plain words become a web search; otherwise they are rejected.
function toHttpUrl(input, { allowSearch }) {
  const t = String(input || '').trim();
  if (!t) return '';
  let candidate = t;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) {
    const [authority] = t.split(/[/?#\\]/, 1);
    const local = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|\[[\da-f:.]+\])(?::\d+)?$/i.test(authority);
    const schemeLike = /^[a-z][a-z0-9+.-]*:(?!\d+([/?#]|$))/i.test(t); // mailto:, javascript:, data: ...
    const host = !/\s/.test(t) && !schemeLike && !authority.includes('@')
      && (local || /^[^:]+\.[^:]{2,}(?::\d+)?$/.test(authority));
    if (!host) return allowSearch ? `https://duckduckgo.com/?q=${encodeURIComponent(t)}` : '';
    candidate = (local ? 'http://' : 'https://') + t;
  }
  try {
    const u = new URL(candidate);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

module.exports = { toHttpUrl };
