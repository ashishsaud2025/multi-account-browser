# Multi-Account Browser

A small desktop app (Electron) for opening websites in several separate accounts at once.
Each account has its own cookies, logins and storage, so you can stay signed in to different
accounts on the same site (for example a personal and a work account) and switch between them
in one click.

Not affiliated with, or endorsed by, any website you open with it.

## Features

- Separate, persistent session per account
- Floating sidebar that slides in and out: click the pill on the edge, press `Ctrl+B`, or hover
  the left edge. Collapsed, only the small pill stays on screen, so the page keeps its full width
- Per-account start page, badge colour, emoji and zoom; drag accounts to reorder
- Several tabs per account, in a strip across the top and nested under the active account in the
  sidebar. `Ctrl+T` new tab, `Ctrl+W` close, `Ctrl+Tab` / `Ctrl+Shift+Tab` next and previous,
  middle-click closes. Links that open in a new tab open here, inside the same account. Tabs are
  remembered between runs and only load when you open them
- Address bar (`Ctrl+L`), back, forward, reload, home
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
    urls.js             turns typed text into an address
    permissions.js      per-account camera, microphone and location rules
    chat.js             reads a whole conversation, formats text and Markdown
    menu.js             application menu and tray menu templates
    util.js             small helpers
  preload/            bridges between the pages and the main process
    sidebar.js
    tabs.js
    toast.js
  adapters/           optional per-site features
    index.js            registry and lookup by hostname
    claude/             one adapter: settings and the page script
  renderer/           the interface, one folder per page
    shared/             theme.css (design tokens, fonts) and icons.js
    sidebar/            the floating account sidebar
    tabs/               the tab strip across the top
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
transparent and floats over the page; the slide is a CSS transition, and the main process only
resizes the view between full size and pill-only (see `src/main/config.js`).

## Notes

- Some sign-in providers block embedded browsers. If a "Sign in with ..." button fails, use the
  site's email login instead.
- Using this app does not change the terms of the websites you open. Follow each site's terms of
  service, including any rules about using more than one account.
- Account data is stored in your user data folder, not in this project.

## Third-party material

- Fonts: Space Grotesk, DM Sans and IBM Plex Mono, SIL Open Font Licence 1.1
- Icons: Material Symbols, Apache License 2.0

Licence texts are in `assets/licenses/`.

## Licence

MIT. See `LICENSE`.
