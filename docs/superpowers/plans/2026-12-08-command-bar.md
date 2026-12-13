# New Tab Command Bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the native New Tab popup with the supplied in-app command bar and ship its five capabilities as separate local commits.

**Architecture:** A transparent `WebContentsView` covers the browser only while the palette is open. Main owns active-account state, navigation and persisted data; the preload exposes scoped operations. The renderer combines local and opt-in remote suggestions without accessing browsing sessions directly.

**Tech Stack:** Electron 33, JavaScript, local HTML/CSS, `node:test`, and jsdom.

**Spec:** [Capability map](../../../COMMAND-BAR-CAPABILITIES.md) and its linked designs.

## Global Constraints

- Use the second mockup, actual account data, and bundled assets. No CDN scripts or new dependencies.
- Preserve the existing tab limit, Home and website-opened tabs. Keep the unrelated `LICENSE` edit out of all commits. Do not push.
- Keep recent URLs and past searches local and account-scoped. Send no autocomplete requests before opt-in.
- Validate the palette IPC sender in main. Render account data, history and remote results as text.

## Review Focus

- Resizing or clicking over a site while the palette is open: preserve overlay bounds and keep the page from receiving scrim clicks (Task 1).
- IME composition: Enter should complete the composition rather than submit a destination (Task 1).
- Target account already at its tab limit: don't switch or create a tab, and preserve the query (Task 2).
- Account deletion or restart: no cross-account matches or reappearing deleted history (Tasks 3 and 4).
- Enable, type, then opt out before Google responds: don't display the response or issue further requests (Task 5).

## File map

`src/main/index.js` orchestrates the window and account operations. `src/preload/new-tab.js` is the narrow palette bridge. `src/renderer/new-tab/index.html`, `command-bar.css` and `command-bar.js` provide the markup, theme and interactions. Keep recent visits, past searches and outbound suggestion policy in their own testable modules under `src/main/`; extend the existing settings/menu pattern for opt-in. Use existing fake-Electron integration tests for main-process contracts and a jsdom suite for keyboard and renderer effects.

### Task 1: Frameless command bar

**Files:** Modify `src/main/index.js`, `src/preload/new-tab.js`, `src/renderer/new-tab/index.html`, `tests/tabs.main.test.js`; add `src/renderer/new-tab/command-bar.css`, `src/renderer/new-tab/command-bar.js`, and `tests/command-bar.renderer.test.js`. Update `tests/helpers/fake-electron.js` only for Electron methods used by the overlay.

**Interfaces:** `newTabApi.get()` returns `{ account: { id, name, badge }, ... }` only to the live palette, `submit(text)` runs the destination in that account, `cancel()` dismisses it. Keep `submit` and `cancel` sender validation. Maintain a renderer suggestion model with `id`, `title`, `detail`, `icon` and an activation callback; later modules add rows to that model. Keep a main helper `resolveTabDestination(text) -> { url, query } | null`, where `query` is `null` for a direct URL, to reuse for alternate accounts and search recording.

- [ ] Write tests for overlay bounds, resize, sender validation, cancellation and an account switch while open. In renderer tests assert that scrim clicks call `cancel`, Enter sends typed input, composing Enter sends nothing, and Escape cancels. Replace assertions tied to the old `BrowserWindow`, not the behavior they protect.
- [ ] Run `node --test tests/tabs.main.test.js tests/command-bar.renderer.test.js`; expect missing overlay and keyboard behavior.
- [ ] Implement the scrim overlay, prior-focus restoration, managed overlay stacking, input and highlighted action, dynamic account badge, and accessible keyboard behavior. Reuse shared local tokens. Do not add fake suggestion rows.
- [ ] Run `npm test`; smoke-test in Electron that `Ctrl+T`, either button, Escape, and scrim clicks behave as specified, across light and dark themes and after resize.
- [ ] Commit `feat: add frameless new tab command bar`.

### Task 2: Functional quick actions

**Files:** Modify the palette renderer, `src/main/index.js`, `src/preload/new-tab.js` and their tests. Reuse `src/adapters/` and the existing tab creation code.

**Interfaces:** Extend `get()` with `quickActions: { claude: boolean, otherAccounts: [{ id, name, badge }] }`. Add `runAction(action, { accountId, text } = {})` with allowed actions `claude`, `home`, and `other-account`; return `{ ok, message? }` on refusal. The selected account must exist, and the sender cannot supply an arbitrary URL for Home or Claude.

- [ ] Write tests: Home opens a fresh tab in the current account, Claude uses the existing adapter URL, choosing a second account keeps the typed destination, and choosing a full account leaves both the current account and the input unchanged. Check accessible pill focus and Escape-to-exit-chooser behavior.
- [ ] Run the targeted palette tests; expect the quick-action behavior to fail.
- [ ] Implement the mockup's pill strip and account chooser. Use the tab-selection path to reveal the new tab only after it has been created successfully. Use target Home for an empty alternate-account input.
- [ ] Run `npm test`; smoke-test the pills and chooser using mouse and keyboard in Electron.
- [ ] Commit `feat: add new tab quick actions`.

### Task 3: Recent URLs

**Files:** Add `src/main/recent-urls.js` and `tests/recent-urls.test.js`; modify the main process, bridge, palette renderer and integration tests.

**Interfaces:** `createRecentUrls(file, { now = Date.now } = {})` returns `record(accountId, { url, title })`, `find(accountId, query)`, and `removeAccount(accountId)`. `find` returns bounded `{ url, title, visitedAt }` rows. Add `newTabApi.history(text)` returning `{ urls }` for the palette's account. A recent URL row opens via the existing destination path.

- [ ] Write tests with two account IDs for deduplication, matching by title/address, reload, size limits and account removal. Assert invalid schemes, credential-bearing URLs and Google search results never appear. Use temporary app-data fixtures.
- [ ] Run `node --test tests/recent-urls.test.js`; expect missing recorder and query support before implementation.
- [ ] Store bounded per-account visits under user data; record successful main-frame navigations, update the title without changing visit order, and remove the account's history on deletion. Render real results with recency labels. Scope history requests to the palette's account in main.
- [ ] Run `npm test`; verify the first visit and a no-match query in Electron.
- [ ] Commit `feat: suggest recent URLs per account`.

### Task 4: Past searches

**Files:** Add `src/main/past-searches.js` and `tests/past-searches.test.js`; extend the palette history integration and renderer. Keep storage separate from visited URLs.

**Interfaces:** `createPastSearches(file, { now = Date.now } = {})` returns `record(accountId, query)`, `find(accountId, query)`, and `removeAccount(accountId)`. Extend `history(text)` to return `{ urls, searches: [{ query, searchedAt }] }`. Add an explicit `search(text)` palette operation for suggestion rows that must run a Google search even if their text resembles a URL.

- [ ] Write tests for saved submissions, reruns, matching and account deletion. Assert no records for drafts or URL opens and that searches opened in another account appear only there.
- [ ] Run `node --test tests/past-searches.test.js tests/tabs.main.test.js`; expect missing persistence/recording.
- [ ] Record only accepted Google searches in the actual destination account. Render a separate past-search row type; selecting it runs a Google search, not URL inference.
- [ ] Run `npm test`; restart Electron with isolated app data and verify retained searches and no cross-account suggestions.
- [ ] Commit `feat: remember past searches per account`.

### Task 5: Opt-in live Google suggestions

**Files:** Add `src/main/google-suggestions.js` and `tests/google-suggestions.test.js`; extend the existing settings default, menu, palette bridge and renderer. Document the setting in `README.md`.

**Interfaces:** `createGoogleSuggestions({ fetch, enabled })` returns `suggest(text, { signal } = {}) -> Promise<string[]>`. Bridge `newTabApi.suggest(text)` is available to the live palette only. Store `googleSuggestions: false` by default and expose the current setting to the renderer; setting changes cancel stale requests and clear visible remote rows on opt-out.

- [ ] Write tests with injected `fetch`: zero calls before opt-in, empty/URL/email-like input sends nothing, debounced typing replaces old requests, opt-out/dismissal suppresses late responses, and failed or invalid responses leave local suggestions usable.
- [ ] Run `node --test tests/google-suggestions.test.js tests/command-bar.renderer.test.js`; expect missing setting/transport behavior.
- [ ] Implement a bounded, time-limited request to Google's HTTPS suggestions service without account cookies, with minimal query parameters and response validation. Debounce in the palette; reject stale results in both the renderer and main lifecycle. Display an opt-in disclosure, and replay a selected suggestion through the explicit Google search operation.
- [ ] Run `npm test`; verify the default-off state and settings behavior in Electron. Use a fake endpoint/transport in tests; never submit personal prompts for verification.
- [ ] Commit `feat: add opt-in Google search suggestions`.

Before handoff, review the entire commit range, run `npm test` and `git diff --check`, and confirm `git status --short --branch` and the local commit sequence. Do not push.
