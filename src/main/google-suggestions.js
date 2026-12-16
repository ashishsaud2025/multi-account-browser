const { toHttpUrl } = require('./urls');

const MAX_QUERY = 180;
const MAX_BYTES = 64 * 1024;
const MAX_RESULTS = 5;

function isSearchText(text) {
  // Avoid sending addresses, including unfinished hostnames, and email input.
  return text.length >= 2 && text.length <= MAX_QUERY && !/[@:/\\?#\[\]\x00-\x1f\x7f]/.test(text)
    && !/(?:^|\s)\S+\.[\p{L}\p{N}.-]*(?:\s|$)/u.test(text)
    && !toHttpUrl(text, { allowSearch: false });
}

async function readSuggestions(response) {
  if (!response.ok || !response.body) return [];
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let json = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BYTES) {
        await reader.cancel();
        return [];
      }
      json += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
  const list = JSON.parse(json + decoder.decode())?.[1];
  if (!Array.isArray(list)) return [];
  const results = new Map();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const text = item.trim();
    const key = text.toLowerCase();
    if (text && text.length <= MAX_QUERY && !/[\x00-\x1f\x7f]/.test(text) && !results.has(key)) results.set(key, text);
    if (results.size === MAX_RESULTS) break;
  }
  return [...results.values()];
}

function createGoogleSuggestions({ fetch = globalThis.fetch, enabled }) {
  async function suggest(input, { signal } = {}) {
    const text = typeof input === 'string' ? input.trim() : '';
    if (!enabled() || !isSearchText(text) || signal?.aborted) return [];
    const request = new URL('https://www.google.com/complete/search');
    request.searchParams.set('client', 'firefox');
    request.searchParams.set('q', text);
    const timeout = AbortSignal.timeout(2500);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const response = await fetch(request, {
        signal: requestSignal, credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
      });
      if (requestSignal.aborted || !enabled()) {
        await response.body?.cancel();
        return [];
      }
      const results = await readSuggestions(response);
      return requestSignal.aborted || !enabled() ? [] : results;
    } catch { return []; }
  }
  return { suggest };
}

module.exports = { createGoogleSuggestions };
