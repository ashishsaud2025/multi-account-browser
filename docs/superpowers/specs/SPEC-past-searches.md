# Past searches

Store Google queries submitted through the palette in a bounded, deduplicated local history, scoped to the account that received the search. Show past searches alongside recent URLs, with their own label, and let the user run them again. Do not record unsubmitted input, plain URL opens or queries from a different account. Clear the relevant history when the user deletes an account.

Use the same local storage approach as recent URLs, without combining URLs and queries in the UI. Run `npm test` to verify recording on submit, matching, rerunning and account isolation.
