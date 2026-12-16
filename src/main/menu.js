// Menu templates for the application menu and the tray. Pure data: index.js turns them into real
// menus, and passes in everything they need (so they can be tested without Electron).
//
// ctx: { accounts, activeId, settings, hasTools, zoom, actions }
// actions: switchTo, findAccount, focusAddress, navigate, chat, toggleSidebar, setZoom, openDevTools,
//          newTab, closeTab, nextTab, prevTab, toggleDownloads, setAskDownload, chooseDownloadFolder,
//          setHoverOpen, setCloseToTray, showWindow, quit
const { label } = require('./util');

function buildAppMenuTemplate(ctx) {
  const { accounts, activeId, settings, hasTools, zoom, actions: a } = ctx;
  return [
    {
      label: 'Accounts',
      submenu: [
        ...accounts.slice(0, 9).map((acc, i) => ({
          label: label(acc),
          type: 'radio',
          checked: acc.id === activeId,
          accelerator: `CmdOrCtrl+${i + 1}`,
          click: () => a.switchTo(acc.id),
        })),
        { type: 'separator' },
        { label: 'Find account…', accelerator: 'CmdOrCtrl+Shift+A', click: a.findAccount },
      ],
    },
    {
      label: 'Tabs',
      submenu: [
        { label: 'New tab', accelerator: 'CmdOrCtrl+T', click: a.newTab },
        { label: 'Close tab', accelerator: 'CmdOrCtrl+W', click: a.closeTab },
        { type: 'separator' },
        { label: 'Next tab', accelerator: 'Ctrl+Tab', click: a.nextTab },
        { label: 'Previous tab', accelerator: 'Ctrl+Shift+Tab', click: a.prevTab },
      ],
    },
    {
      label: 'Navigate',
      submenu: [
        { label: 'Go to address…', accelerator: 'CmdOrCtrl+L', click: a.focusAddress },
        { label: 'Home', accelerator: 'Alt+Home', click: () => a.navigate('home') },
        { label: 'Back', accelerator: 'Alt+Left', click: () => a.navigate('back') },
        { label: 'Forward', accelerator: 'Alt+Right', click: () => a.navigate('forward') },
      ],
    },
    {
      label: 'Chat',
      submenu: [
        { label: 'New chat', accelerator: 'CmdOrCtrl+N', enabled: hasTools, click: () => a.navigate('new') },
        { type: 'separator' },
        { label: 'Copy whole chat', accelerator: 'CmdOrCtrl+Shift+C', enabled: hasTools, click: () => a.chat('copy-text') },
        { label: 'Copy whole chat as Markdown', accelerator: 'CmdOrCtrl+Shift+M', enabled: hasTools, click: () => a.chat('copy-md') },
        { label: 'Copy last reply', accelerator: 'CmdOrCtrl+Shift+L', enabled: hasTools, click: () => a.chat('copy-last') },
        { label: 'Save chat as Markdown file…', accelerator: 'CmdOrCtrl+Shift+S', enabled: hasTools, click: () => a.chat('save-md') },
        { type: 'separator' },
        { label: 'Copy chat diagnostics', enabled: hasTools, click: () => a.chat('debug') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Toggle sidebar', accelerator: 'CmdOrCtrl+B', click: a.toggleSidebar },
        { label: 'Downloads', accelerator: 'CmdOrCtrl+J', click: a.toggleDownloads },
        { type: 'separator' },
        { label: 'Zoom in', accelerator: 'CmdOrCtrl+=', click: () => a.setZoom(zoom + 0.1) },
        { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: () => a.setZoom(zoom - 0.1) },
        { label: 'Reset zoom', accelerator: 'CmdOrCtrl+0', click: () => a.setZoom(1) },
        { type: 'separator' },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => a.navigate('reload') },
        { label: 'Developer Tools', accelerator: 'CmdOrCtrl+Shift+I', click: a.openDevTools },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Settings',
      submenu: [
        {
          label: 'Open sidebar when hovering the left edge',
          type: 'checkbox',
          checked: settings.hoverOpen,
          click: (item) => a.setHoverOpen(item.checked),
        },
        {
          label: 'Keep running in the tray when the window is closed',
          type: 'checkbox',
          checked: settings.closeToTray,
          click: (item) => a.setCloseToTray(item.checked),
        },
        {
          label: 'Ask where to save each download',
          type: 'checkbox',
          checked: settings.askDownloadLocation,
          click: (item) => a.setAskDownload(item.checked),
        },
        { label: 'Download folder…', click: a.chooseDownloadFolder },
        {
          label: 'Live Google suggestions',
          type: 'checkbox',
          checked: settings.googleSuggestions === true,
          click: (item) => a.setGoogleSuggestions(item.checked),
        },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: a.quit },
      ],
    },
  ];
}

function buildTrayTemplate(ctx) {
  const { accounts, activeId, actions: a } = ctx;
  return [
    { label: 'Show window', click: a.showWindow },
    { type: 'separator' },
    ...accounts.map((acc) => ({
      label: label(acc),
      type: 'radio',
      checked: acc.id === activeId,
      click: () => { a.showWindow(); a.switchTo(acc.id); },
    })),
    { type: 'separator' },
    { label: 'Quit', click: a.quit },
  ];
}

module.exports = { buildAppMenuTemplate, buildTrayTemplate };
