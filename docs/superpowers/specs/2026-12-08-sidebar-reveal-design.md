# Sidebar height and reveal preference

In immersive mode the accounts sidebar uses the full client height instead of leaving 88 px empty above it. The top overlay still takes priority where they overlap; neither reveal resizes the webpage.

Put a persistent **Sidebar style** selector in the sidebar. **Edge hover** is the default in both window modes: there is no visible handle when collapsed, and the pointer can reveal accounts anywhere along the left edge. **Compact** restores the visible pill and its click/hover behavior. The existing hover setting still controls automatic opening, and `Ctrl+B` works with either style. New profiles start collapsed; existing profiles keep their saved open/closed preference. Opening via hover must not overwrite that preference or steal focus.

Reuse the main process's existing edge detector rather than adding a permanent hit strip that intercepts clicks on the page. Reuse the sidebar and its existing animation for both styles. Keep taskbar and top-edge behavior unchanged.
