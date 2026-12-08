// Optional integrations for supported sites.
const claude = require('./claude');

const ADAPTERS = [claude];

function adapterFor(url) {
  try {
    const host = new URL(url).hostname;
    return ADAPTERS.find((a) => a.hosts.test(host)) || null;
  } catch {
    return null;
  }
}

module.exports = { ADAPTERS, adapterFor };
