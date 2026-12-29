const fs = require('node:fs');
const { FiltersEngine, Request } = require('@ghostery/adblocker');

function createAdBlocker({ filterFile, enabled }) {
  let engine;

  function getEngine() {
    if (engine === undefined) {
      try {
        engine = FiltersEngine.parse(fs.readFileSync(filterFile, 'utf8'), { loadCosmeticFilters: false });
      } catch (error) {
        console.warn('Could not load the ad filter list:', error.message);
        engine = null;
      }
    }
    return engine;
  }

  return function attach(session) {
    session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
      if (!enabled() || details.resourceType === 'mainFrame') return callback({});

      const blocker = getEngine();
      if (!blocker) return callback({});
      const request = Request.fromRawDetails({
        url: details.url,
        sourceUrl: details.frame?.url || details.referrer || '',
        type: details.resourceType,
      });
      const { match, redirect } = blocker.match(request);
      callback(redirect ? { redirectURL: redirect.dataUrl } : { cancel: match });
    });
  };
}

module.exports = { createAdBlocker };
