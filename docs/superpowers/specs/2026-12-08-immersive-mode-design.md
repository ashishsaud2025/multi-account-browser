# Immersive browsing mode

## Goal

Give the webpage the full app window while browsing, and reveal controls when the pointer reaches an edge. Keep Windows in charge of taskbar auto-hide. Do not enter OS fullscreen, change taskbar settings, or maximize a restored window just because the mode changed.

## Behavior

- `F11` or a View menu item toggles immersive mode. Outside immersive mode, the top controls stay visible and the page starts below them. The mode switch does not recreate the desktop window, reload tabs, or alter account sessions.
- In immersive mode, the title controls, the six menu groups, and the tab strip reveal together at the top edge. They slide over the page, which stays at the same size and scroll position. Keep the controls visible while using them, including when a menu is open. Hide them after the pointer leaves. Respect reduced motion and keep existing shortcuts working with either edge hidden.
- Hide the left sidebar and its collapsed handle in immersive mode. If sidebar hover is enabled, the left edge still reveals the sidebar without stealing page focus. `Ctrl+B` works even when hover is disabled. Restore the prior sidebar setting when leaving immersive mode.
- Keep Minimize, Maximize/Restore, Close, window dragging, and resize. Close keeps the current close-to-tray behavior. Downloads and History remain usable, as do the address bar and New Tab palette.
- Use bundled styling and the existing menu actions. No new dependencies. Normal mode remains the default; toggling immersive mode is not a taskbar or fullscreen preference.

## Approach and commit boundaries

Use one frameless window and an app-drawn title/menu bar. Keep the existing tab and account views. A native frame cannot slide over the page; swapping two windows instead would risk focus changes and disrupt live tabs. In normal mode, reserve space for the top bar. In immersive mode, change its visibility and position without resizing the web views on hover. Detect pointer proximity without injecting code into websites or covering their top and left click targets with permanent hit areas.

1. **Window controls and menus:** Add the custom title/menu bar in normal mode and preserve command shortcuts, window actions, and tray behavior.
2. **Immersive top edge:** Add the `F11` toggle, edge reveal, overlay layout, and taskbar-safe window behavior.
3. **Immersive left edge:** Hide the collapsed handle, preserve `Ctrl+B`, honor the hover setting, and restore the normal sidebar state. Document the controls in `README.md`.

Test each commit with the existing suite. Check the final result in Electron on Windows: restored and maximized geometry, taskbar work-area bounds, open menus and their accelerators, normal/immersive toggling, pointer reveal, and deactivation. Keep all commits local.
