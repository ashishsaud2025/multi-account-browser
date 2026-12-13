# Recent URLs

Capture successful top-level HTTP(S) visits into a bounded, deduplicated local history per account under the app's user-data directory. Start collecting after the update; don't fabricate prior history. Exclude local app pages, URLs containing credentials, and Google search result URLs handled by the past-search module. Rank by recency, filter by title or address, and let selecting a row open that URL in a new tab. Clear the deleted account's entries when its account is removed.

Keep persistence in `src/main/` and test under `tests/`. Run `npm test` to verify persistence, bounds, filtering, deletion and isolation across accounts.
