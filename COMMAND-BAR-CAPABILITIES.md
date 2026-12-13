# New Tab command bar: capability map

| Module | Responsibility | Depends on |
|---|---|---|
| [command-bar](docs/superpowers/specs/2026-12-08-command-bar-design.md) | Overlay, keyboard navigation, URL or Google search, account badge | — |
| [quick-actions](docs/superpowers/specs/SPEC-quick-actions.md) | Claude shortcut, account home, destination account chooser | command-bar |
| [recent-urls](docs/superpowers/specs/SPEC-recent-urls.md) | Local, account-scoped visited URL suggestions | command-bar |
| [past-searches](docs/superpowers/specs/SPEC-past-searches.md) | Local, account-scoped search suggestions | command-bar |
| [live-suggestions](docs/superpowers/specs/SPEC-live-suggestions.md) | Opt-in Google autocomplete | command-bar, past-searches |

Build in table order and commit each module separately. Keep all commits local.
