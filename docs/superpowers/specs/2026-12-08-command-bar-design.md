# New Tab command bar

## Objective and approach

Implement the second mockup over the real browser window. Use its top-centered rounded card, dimmed page, search row, account badge, quick-action strip, suggestions and keyboard footer. Populate rows from real app state as each module lands, without placeholder history.

Use a transparent local `WebContentsView` over the browser content. It can dim and intercept clicks over the site without recreating the browser shell or relying on a separate transparent OS window. Restyling the existing child window would be simpler but would not provide the same in-app placement and scrim. Reuse `src/renderer/shared/theme.css`, bundled icons and fonts; no CDN or new dependencies.

## Behavior and boundaries

- Either New Tab button or `Ctrl+T` opens the palette with focus in the input. Arrow keys navigate visible suggestions, Enter activates the selected row, and Escape or a scrim click closes it without opening a tab. Tab reaches the quick actions. Restore the previous focus on cancellation where possible.
- Preserve the current URL-versus-Google-search resolution and the existing account tab limit. Use the active account name and color. Unrelated account switches dismiss the palette.
- `src/main/index.js` owns overlay lifecycle, navigation and contextual IPC validation. `src/preload/new-tab.js` exposes only palette operations. `src/renderer/new-tab/` renders the card and handles keyboard interaction. Later modules supply suggestion data; the renderer treats all incoming text as text, never HTML.
- Keep the mockup's layout in light and dark themes. Do not change how sites open tabs, how account sessions are partitioned, or how Home works outside the palette.

## Verification

Use the existing JavaScript and CSS conventions. Run `npm test` for each module; start Electron with `npm start` for visual and focus checks. Add Node tests under `tests/` for main-process behavior and renderer tests with the existing DOM test dependency. Verify the scrim, resizing, keyboard navigation, empty input, and both themes in Electron. Ask before adding dependencies or changing packaging.
