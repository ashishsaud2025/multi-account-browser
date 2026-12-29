// Constants and path helpers shared by the main process.
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

module.exports = {
  APP_NAME: 'Multi-Account Browser',

  // Sidebar geometry. Keep in sync with src/renderer/sidebar/index.html:
  // 12px margin + 276px card + 42px handle column = 330px.
  // Open, the sidebar view is transparent and floats over the page. Collapsed, it shrinks to the
  // pill only, so the page underneath stays fully clickable.
  SIDEBAR_VIEW_W: 330,
  HANDLE_COL_W: 42,
  PILL_BOX_H: 112,
  SLIDE_MS: 320, // a little longer than the 300ms CSS slide

  // Tab strip across the top of the window. Keep in sync with src/renderer/tabs/index.html:
  // 6px margin + 40px bar + 6px margin = 52px. The page view sits directly below it.
  TABBAR_H: 52,
  MAX_TABS: 30, // per account

  // Preferred downloads popover size, capped to the space in the main window.
  DL_VIEW_W: 600,
  DL_VIEW_H: 460,

  // Defaults for new and older settings files.
  DEFAULT_SETTINGS: {
    bounds: null,
    maximized: false,
    sidebarOpen: false,
    sidebarStyle: 'edge',
    hoverOpen: true,
    closeToTray: true,
    trayHintShown: false,
    askDownloadLocation: false, // false: save straight to the download folder
    downloadDir: '',            // '' means the system Downloads folder
    googleSuggestions: false,  // opt in before sending partial queries to Google
    blockAds: true,
  },

  asset: (...parts) => path.join(ROOT, 'assets', ...parts),
  renderer: (...parts) => path.join(ROOT, 'src', 'renderer', ...parts),
  preload: (name) => path.join(ROOT, 'src', 'preload', name),
};
