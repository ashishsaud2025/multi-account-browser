# Account History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open the active account's saved browsing history with `Ctrl+H` or from the tab strip.

**Architecture:** Reuse the two local history stores. Add a local `WebContentsView` in the page area, with the real tab strip and sidebar above it. The main process owns account scoping, confirmation and navigation.

**Tech Stack:** Electron, HTML/CSS/JavaScript, `node:test`, and jsdom.

**Spec:** [Account History panel](../specs/2026-12-08-account-history-design.md).

## Global Constraints

- Keep 60 distinct URLs and 60 distinct searches per account; document both in `README.md`. Preserve the command bar's five-match limit per type.
- Use bundled styling and icons; no network assets, new dependencies or history import. Leave `LICENSE` untouched and do not push.

## Review Focus

- Account changes while a clear-confirmation dialog is open must not allow a subsequent operation to target the new account.
- Entries must open only recorded destinations, within the account and subject to its existing tab limit.
- Opening the panel must neither navigate nor create a real site tab. Resizing must preserve sidebar and tab-strip access.
- Filters must distinguish no history from no results, and day groups must use local dates across midnight.
- A deleted item must disappear from both the panel and the command bar, including after restart.

### Task 1: Shared history list and per-entry deletion

**Files:** `src/main/recent-urls.js`, `src/main/past-searches.js`, `tests/recent-urls.test.js`, `tests/past-searches.test.js`.

**Interfaces:** Both stores add `list(accountId)` returning copies of all retained rows. Add `remove(accountId, url)` for visited pages and `remove(accountId, query)` for searches; return whether an entry was removed. Add `clearSince(accountId, cutoffMs)` returning the number removed; `-Infinity` represents All time.

- [ ] Add tests that save six rows, see all six in `list`, and keep the existing five-row `find` cap. Delete one row and clear recent rows (including the range boundary) in one account, reload the store, and assert older rows and a second account stay unchanged.
- [ ] Run `node --test tests/recent-urls.test.js tests/past-searches.test.js`; expect new list/delete tests to fail.
- [ ] Implement both local store interfaces without changing record collection or persistence format.
- [ ] Run `npm test`; expect no failures. Commit `feat: expose saved account history`.

### Task 2: History panel, controls, and documentation

**Files:** `src/main/index.js`, `src/main/menu.js`, `src/preload/history.js`, `src/preload/tabs.js`, `src/renderer/history/`, `src/renderer/tabs/index.html`, `tests/history.main.test.js`, `tests/history.renderer.test.js`, and `README.md`.

**Interfaces:** `history:get` returns `{ account, entries }` for the active panel sender. Each entry supplies `kind`, `key`, `title`, `url`, `visitedAt`. `history:open` and `history:remove` accept `(kind, key)` and act only on records still present in the panel's account. The local modal confirms before invoking `history:clear` with one of `hour`, `day`, `week`, `four-weeks`, `all`; main validates the range and clears only both history stores. `history:close` restores the page; `history:toggle` opens/closes the panel. Use `CmdOrCtrl+H` and `CmdOrCtrl+Shift+Delete` in View, send `history:show-clear` to open the dialog, and add `historyOpen` to tab-strip state.

- [ ] Add main tests for toggle/layout with unchanged tab count, stale sender/cross-account rejection, validated duration clearing, account switching during confirmation, and reopening an entry under the normal tab limit. Add renderer tests for local-day grouping, live title/URL filtering, empty/no-match copy, row/keyboard interactions, and clearing only after confirming a checked history option and selected duration.
- [ ] Run `node --test tests/history.main.test.js tests/history.renderer.test.js`; expect missing panel behavior.
- [ ] Implement the page-area view, account-validated controls, and mockup styling. Reuse the top bar/sidebar and close the view when another account or tab is selected. Document the retention limit in `README.md`.
- [ ] Run `npm test` and smoke-test in Electron with a seeded account and a second account. Verify `Ctrl+H`, filtering, removing an entry, resize and light/dark appearance. Run `git diff --check` and review the commit range.
- [ ] Commit `feat: add account history panel` locally.
