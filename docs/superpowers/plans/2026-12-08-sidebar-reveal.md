# Sidebar Reveal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the immersive sidebar its full height and make edge hover the default with an optional compact handle.

**Architecture:** Keep the existing sidebar view and edge detector. Store `sidebarStyle` in normal settings (`edge` or `compact`); keep hover-open state separate from the persisted manual open/closed state. The sidebar preload exposes one validated setter.

**Tech Stack:** Electron, HTML/CSS/JS, Node tests, Windows Electron smoke tests.

**Spec:** [Sidebar height and reveal preference](../specs/2026-12-08-sidebar-reveal-design.md).

## Global Constraints

- No webpage resize or focus steal on hover, no new dependencies, no OS fullscreen or taskbar changes.
- Preserve the hover-disable setting and the `Ctrl+B` shortcut. Never push or include `LICENSE`.

## Review Focus

- An upgraded profile that lacks the style key must default to Edge hover without overwriting a saved open/closed state (Task 2).
- Edge-hidden views must not intercept clicks on the page. Compact must still show a working handle (Task 2).
- Holding an address field open, disabling hover, dropping window focus, or switching styles must not leave stale hover state (Task 2).
- Revealing the top controls must not resize the page or reduce the immersive sidebar height (Task 1).

### Task 1: Taller immersive sidebar

**Files:** `src/main/index.js`, `tests/immersive.test.js`.

- [ ] Add a test that checks full sidebar height in immersive mode and unchanged site bounds when the controls are revealed. Run it and confirm the old 88 px inset makes it fail.
- [ ] Place the immersive sidebar at client y=0. Keep the top controls above it.
- [ ] Run `npm test` and verify Electron geometry. Commit `fix: give the immersive sidebar full height`.

### Task 2: Default edge hover and saved style

**Files:** `src/main/config.js`, `src/main/index.js`, `src/preload/sidebar.js`, `src/renderer/sidebar/index.html`, `tests/immersive.test.js`, `tests/store.test.js`, `README.md`, and affected normal-layout tests.

**Interfaces:** Sidebar state supplies `sidebarStyle`; `sidebar:style` accepts only `edge` or `compact` from the sidebar view. Edge style runs the main left-edge tracker in focused, visible windows when hover is enabled. Compact uses the existing pill path, including when immersive is on.

- [ ] Add red tests for normal-window edge reveal, focus and geometry, hover-disabled keyboard recovery, style switch persistence, and restoration of the compact pill.
- [ ] Implement the collapsed state, shared tracking, sidebar selector, and README instructions. Keep manual open/closed state and hover-open state separate.
- [ ] Run `npm test`, `git diff --check`, and Electron checks for both styles in both modes. Commit `feat: add edge and compact sidebar styles`.
