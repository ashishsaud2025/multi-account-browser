# Live Google suggestions

Ship with autocomplete off. Provide a Settings toggle and an in-palette explanation that opting in sends partial search text to Google before Enter. When enabled, send debounced search-like input only, without account cookies, titles, history or typed website addresses. Discard stale responses on edits, account change, dismissal or opt-out. If Google is unreachable, retain local suggestions and normal URL/search submission.

Keep requests in `src/main/`; validate and bound remote results before displaying them. Label results as Google suggestions and save a result to past searches only when the user runs it. Run `npm test` with a fake transport to verify zero requests by default, query filtering, stale response handling and graceful network failure. Do not add third-party scripts to the renderer.
