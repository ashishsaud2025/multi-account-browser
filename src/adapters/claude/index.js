// Claude chat adapter. Copy this folder and register another adapter in ../index.js.
const path = require('path');

module.exports = {
  id: 'claude',
  hosts: /(^|\.)claude\.ai$/,
  scriptPath: path.join(__dirname, 'scrape.js'),  // runs inside the page and returns the messages
  userSelector: '[data-testid="user-message"]',    // used to find the scrolling container
  newChatUrl: 'https://claude.ai/new',
};
