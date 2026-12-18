# Account History panel

## Design

Use the supplied mockup inside the existing browser shell. Add a History control to the real tab strip and a `Ctrl+H` toggle. The panel replaces the visible page area while open without creating a web tab or navigating the existing one. Keep the real sidebar and tabs usable. Opening a history entry opens a new tab in the same account. Switching accounts closes the panel so the next open shows only that account's history.

Reuse the New Tab history stores. A separate window would lose the in-app tab-strip layout, and a separate history store would cause panel deletions and autocomplete suggestions to disagree. Build the panel with the app's local theme, icons and fonts in light and dark mode. Show the real account badge, local date groups, time, title, and URL. Filter by title or displayed URL. Show distinct empty and no-match states.

Remove an individual entry from the corresponding history store. Confirm before clearing the active account's saved URLs and searches; clearing does not affect another account, open tabs, cookies or downloads. Reuse the same bound for the panel and New Tab data: **60 distinct URLs and 60 distinct searches per account**. Document that limit in `README.md`. Do not increase collection or import past data.

Use the supplied Clear browsing data modal, opened from the panel or with `Ctrl+Shift+Delete`. Default to Past hour; offer Past day (24 hours), Past 7 days, Past 4 weeks, and All time. Show one checked option, Browsing history, with the real count for the selected range. Leave cache, cookies/site data, and downloads out of this version. Cancel, Escape, and the close button dismiss the dialog without changing history.
