# Immersive Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Windows users fill the app window with the webpage while keeping the app controls available at the edges.

**Architecture:** Keep one Windows `BrowserWindow` with a custom chrome view and existing tab and sidebar views. The main process owns geometry and pointer tracking; the new chrome renderer owns the visual controls and delegates commands to main.

**Tech Stack:** Electron 33, bundled HTML/CSS/JS, Node tests, and Windows Electron smoke tests.

**Spec:** [Immersive browsing mode](../specs/2026-12-08-immersive-mode-design.md).

## Global Constraints

- No OS fullscreen or taskbar changes for immersive mode. Normal Windows maximize and restore remain available.
- Do not recreate the desktop window or reload site views on toggles. Do not inject edge tracking into webpages or install new dependencies.
- Preserve the existing account, menu, tab, tray, and history behavior. Keep commits local and leave `LICENSE` untouched.

## Review Focus

- Existing app shortcuts still work from a focused page when the frame is hidden; an open popup keeps its own keyboard navigation (Tasks 1 and 2).
- Maximize, restore and minimize preserve correct taskbar/work-area behavior; Close uses the existing tray policy (Task 1).
- Moving from the edge into a pop-up menu must not hide its parent controls, and hovering must not resize or focus the site (Task 2).
- The display at negative coordinates, a blurred window, and reduced motion must not leave stale chrome in front of the page (Task 2).
- Entering and exiting with the sidebar in either state, with or without hover enabled, restores its normal state (Task 3).

### Task 1: Replace the Windows frame with app controls

**Files:** `src/main/index.js`, `src/main/menu.js`, `src/main/window-chrome.js`, `src/preload/window-chrome.js`, `src/renderer/window-chrome/`, `tests/window-chrome.test.js`, `tests/main.smoke.test.js`, and the fake Electron helper as needed.

**Interfaces:** `chrome:get` returns window title, maximize state and menu labels; `chrome:action(action)` accepts `minimize`, `maximize-toggle`, `close`; `chrome:menu(id, x, y)` opens the current menu anchored to its button. Validate the sender and menu IDs. Keep the popup and accelerators derived from `buildAppMenuTemplate`.

- [ ] Write tests for frameless window setup, chrome bounds, Minimize, Maximize/Restore, and Close. Verify representative current accelerators use the same menu actions as popup selections.
- [ ] Run the targeted Node tests; expect no chrome/command wiring before implementation.
- [ ] Add the title and menu overlay view with a draggable area, accessible controls and no-drag menu buttons. Keep normal top chrome space reserved. Preserve Windows shortcuts without showing a native menu bar; if native accelerator dispatch is unavailable when the menu is detached, dispatch the same menu commands from window-scoped `before-input-event` handlers rather than using global hotkeys.
- [ ] Run `npm test` and check menus, accelerators, resizing, tray Close and maximize/restore in Electron on Windows.
- [ ] Commit `feat: add custom window controls and menus`.

### Task 2: Top edge and immersive toggle

**Files:** `src/main/index.js`, `src/main/immersive.js`, `src/main/menu.js`, window-chrome preload and renderer as needed, and `tests/immersive.test.js`.

**Interfaces:** `{ enabled, topVisible, menuOpen }` governs top chrome. `F11` and the View menu invoke `toggleImmersive()`; neither calls `setFullScreen`. Use `screen.getCursorScreenPoint()` against window content bounds and keep chrome pinned while a native popup is open. Stop edge tracking when the app is hidden or not focused, except to retain an open menu.

- [ ] Write tests for page bounds staying constant between hidden and revealed states, menu hold, pointer exit, lost focus, nonzero/negative screen coordinates and reduced motion. Verify no fullscreen call and no site WebContents replacement.
- [ ] Run the targeted Node tests; expect immersive toggle and hover behavior to fail.
- [ ] Add taskbar-safe immersive mode and animate the top controls over the page, without putting a permanent click target at the top edge. Preserve unrelated overlays and close the popup cleanly on exit.
- [ ] Run `npm test` and verify F11, physical hover, minimized/restored/maximized behavior and taskbar access on Windows.
- [ ] Commit `feat: reveal top controls in immersive mode`.

### Task 3: Hide the sidebar handle in immersive mode

**Files:** `src/main/index.js`, `src/main/immersive.js`, `src/renderer/sidebar/index.html`, `tests/immersive.test.js`, and `README.md`.

**Interfaces:** Keep the normal sidebar preference separate from temporary immersive sidebar visibility. While immersive, `Ctrl+B` toggles the sidebar and the main edge tracker may reveal it if the existing hover preference is on. No collapsed pill remains visible.

- [ ] Write tests for hover enabled/disabled, hot-edge entry and exit, keyboard opening with hover off, and restoring the prior sidebar setting on mode exit.
- [ ] Run the targeted Node tests; expect the immersive sidebar assertions to fail before implementation.
- [ ] Add sidebar visibility and focus behavior, including preventing accidental dismissal while the user is typing. Document `F11`, both edges, `Ctrl+B`, and the taskbar behavior in `README.md`.
- [ ] Run `npm test`, smoke-test the combined view and run `git diff --check`. Confirm the branch's local commits before final review.
- [ ] Commit `feat: hide the sidebar handle in immersive mode`.
