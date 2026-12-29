# Multi-Account Browser

A small desktop app (Electron) for opening websites in several separate accounts at once.
Each account has its own cookies, logins and storage, so you can stay signed in to different
accounts on the same site (for example a personal and a work account) and switch between them
in one click.

Not affiliated with, or endorsed by, any website you open with it.

## Features

- Separate, persistent session per account
- Floating sidebar: the default **Edge hover** style reveals accounts anywhere along the left
  edge and hides the handle when closed. Choose **Compact** under **Sidebar style** in the
  sidebar to restore the small clickable handle. Both styles work with `Ctrl+B` and keep the
  page full width. **Settings → Open sidebar when hovering the left edge** controls hover.
- Per-account start page, badge colour, emoji and zoom; drag accounts to reorder
- Several tabs per account, in a strip across the top and nested under the active account in the
  sidebar. `Ctrl+T` opens the New Tab command bar for a URL or Google search, `Ctrl+W` closes a tab, and
  `Ctrl+Tab` / `Ctrl+Shift+Tab` go to the next or previous tab. Middle-click closes a tab.
  Links that open in a new tab open here, inside the same account. Tabs are
  remembered between runs and only load when you open them
- Downloads with progress: a button in the tab strip shows the percentage while something
  downloads, and `Ctrl+J` opens the list (speed, time left, pause, resume, cancel, try again,
  show in folder). Files go straight to your Downloads folder and never overwrite an existing
  file. The folder can be changed, or you can be asked each time (Settings menu). Finished
  downloads are remembered between runs
- Address bar (`Ctrl+L`), back, forward, reload, home
- Ad blocking is on by default in every account and uses the bundled EasyList filters. Turn it
  off in **Settings → Block ads** and reload the page if a site needs it.
- On Windows, the app starts in **Immersive mode**: the page fills the app window without
  changing Windows taskbar behavior. Hover at the top to reveal the window controls, menus
  and tabs. Press `F11` (or choose **View → Immersive mode**) to toggle always-visible controls.
  The same sidebar style applies in either mode, and `Ctrl+B` works even when hover is off.
- The New Tab command bar suggests recent URLs and past searches from the current account.
  **Settings > Live Google suggestions** is off by default. If you enable it, the app sends
  eligible partial searches to Google before Enter, without your account's cookies.
- **History** (`Ctrl+H`) shows the last **60 distinct URLs and 60 distinct searches per account**.
  Filter by title or URL, remove individual entries, or use **Clear history** (`Ctrl+Shift+Delete`)
  to clear a time range for that account. This also updates New Tab suggestions and leaves cache,
  cookies, and downloads untouched.
- Find an account by name (`Ctrl+Shift+A`); `Ctrl+1` to `9` switch directly
- Remembers window size and position; optional tray icon
- Light and dark theme that follows the system
- Camera, microphone and location are blocked unless you allow them, per site
- Optional chat tools on supported sites: copy a whole conversation as text or Markdown, copy the
  last reply, or save it to a file

## Run

```bash
npm install
npm start
```

## Test

```bash
npm test
```

The tests cover address handling, saved data, chat merging and formatting, the menus, the
Claude page script (using jsdom), and an integration run of the main process against a fake
Electron, so no window is opened.

To look at the interface without launching Electron (needs Playwright):

```bash
python scripts/preview.py
```

This writes light and dark screenshots of every page to `scripts/out/`.

## Build a Windows installer

```bash
npm run build
```

The installer is written to `dist/`.

## Project layout

```
assets/
  icons/              app icon (png, ico) and tray icon
  fonts/              bundled fonts (no network needed)
  licenses/           licences for the bundled fonts and icons
scripts/
  preview.py          renders every page to screenshots
src/
  main/               the Electron main process
    index.js            windows, views, sidebar, accounts, IPC, startup
    bootstrap.js        runs first: data-folder migration, browser identity
    config.js           constants, sidebar geometry, path helpers
    store.js            reads and writes accounts.json
    tabs.js             tab bookkeeping (open, close, cycle), no Electron needed
    downloads.js        download manager: progress, pause, cancel, retry, history
    files.js            safe file names and non-overwriting save paths
    urls.js             turns typed text into an address
    permissions.js      per-account camera, microphone and location rules
    chat.js             reads a whole conversation, formats text and Markdown
    menu.js             application menu and tray menu templates
    util.js             small helpers
  preload/            bridges between the pages and the main process
    sidebar.js
    tabs.js
    new-tab.js
    downloads.js
    toast.js
  adapters/           optional per-site features
    index.js            registry and lookup by hostname
    claude/             one adapter: settings and the page script
  renderer/           the interface, one folder per page
    shared/             theme.css (design tokens, fonts), icons.js, format.js (sizes, times)
    sidebar/            the floating account sidebar
    tabs/               the tab strip across the top
    new-tab/            URL or Google search prompt
    downloads/          the downloads list that opens under the strip
    start/              new-tab page for accounts without a start site
    error/              "can't reach this site" page
    toast/              small notification
tests/                node:test suite, with a fake Electron in helpers/
```

## Adding chat tools for another site

Copy `src/adapters/claude/`, change the hostname, selectors and `newChatUrl`, adjust the page
script, and add it to the list in `src/adapters/index.js`. The sidebar buttons and Chat menu
switch on automatically for matching sites. Sites change their page structure from time to time,
so adapters may need updating.

## Design

Colours, type and spacing live in `src/renderer/shared/theme.css` as CSS variables, with light
and dark values. Icons are inlined from `src/renderer/shared/icons.js`. The sidebar view is
transparent and floats over the page. The sidebar uses a CSS transition and a native view that
shrinks to its handle in Compact, or becomes invisible when Edge hover is collapsed.

## Notes

- Some sign-in providers block embedded browsers. If a "Sign in with ..." button fails, use the
  site's email login instead.
- Using this app does not change the terms of the websites you open. Follow each site's terms of
  service, including any rules about using more than one account.
- Account data is stored in your user data folder, not in this project.
- Downloads are saved as soon as they start, and a download that is still running when you quit
  the app is lost. Clicking a finished download only shows it in its folder; the app never runs
  downloaded files.

## Third-party material

- Fonts: Space Grotesk, DM Sans and IBM Plex Mono, SIL Open Font Licence 1.1
- Icons: Material Symbols, Apache License 2.0

Licence texts are in `assets/licenses/`.

## Licence

MIT. See `LICENSE`.
