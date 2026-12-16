const test = require('node:test');
const assert = require('node:assert/strict');
const { createGoogleSuggestions } = require('../src/main/google-suggestions');

test('autocomplete sends only eligible search text after opt-in, without credentials', async () => {
  let enabled = false;
  const calls = [];
  const google = createGoogleSuggestions({ enabled: () => enabled, fetch: async (url, options) => {
    calls.push([url, options]);
    return Response.json(['electron browser', ['  Electron tabs ', 'Electron tabs', 77, 'Electron profiles']]);
  } });
  assert.deepEqual(await google.suggest('electron browser'), []);
  enabled = true;
  for (const text of ['', 'a', 'foo@example.org', 'https://example.org/data', 'example.org', '[::1]', 'localhost:3000', 'partial.example.', 'look at http://example.org']) {
    assert.deepEqual(await google.suggest(text), [], text);
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(await google.suggest('electron browser'), ['Electron tabs', 'Electron profiles']);
  const [[url, options]] = calls;
  assert.equal(new URL(url).origin, 'https://www.google.com');
  assert.equal(new URL(url).searchParams.get('q'), 'electron browser');
  assert.deepEqual([...new URL(url).searchParams.keys()], ['client', 'q']);
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
});

test('autocomplete discards late responses after opt-out or cancellation', async () => {
  let enabled = true;
  let respond;
  let signal;
  const google = createGoogleSuggestions({ enabled: () => enabled, fetch: (_url, options) => {
    signal = options.signal;
    return new Promise((resolve) => { respond = () => resolve(Response.json(['x', ['late result']])); });
  } });
  let pending = google.suggest('old query');
  enabled = false;
  respond();
  assert.deepEqual(await pending, []);
  enabled = true;
  const controller = new AbortController();
  pending = google.suggest('another query', { signal: controller.signal });
  controller.abort();
  assert.equal(signal.aborted, true);
  respond();
  assert.deepEqual(await pending, []);
});

test('autocomplete handles transport failures, invalid JSON and oversized responses', async () => {
  for (const fetch of [async () => { throw Error('offline'); }, async () => new Response('{oops'),
    async () => Response.json(['q', ['x'.repeat(70_000)]]), async () => Response.json({ unexpected: [] })]) {
    const google = createGoogleSuggestions({ enabled: () => true, fetch });
    assert.deepEqual(await google.suggest('test query'), []);
  }
});
