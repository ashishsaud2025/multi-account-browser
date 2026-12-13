# Quick actions

Add the pill strip from the mockup. For a Claude account, **Claude new chat** uses the existing adapter's new-chat URL. **Account start page** opens that account's configured home in a new tab, or the built-in start page if it has no configured home. **Open in another account** keeps the typed destination, lists real accounts, and activates a new tab in the chosen account. If the query is empty, use that account's start page. Escape exits the chooser before closing the palette.

Keep navigation and tab-limit validation in `src/main/`; use the existing account and tab APIs rather than duplicating session logic. Run `npm test` and verify click and keyboard operation in Electron, including a target account at its tab limit.
