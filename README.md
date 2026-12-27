# Session Delete for DeepSeek Harness

Optional local plugin for DeepSeek Harness Desktop that permanently deletes one conversation tree or one registered workspace after a preview and explicit confirmation. Local session memory, backups and source folders stay separate.

## Compatibility

- `engines.dsh` is `^0.4.0-rc.1`; the plugin was migrated for DSH Desktop 0.4.0-rc.1, where `Workspace.path` was removed and a workspace directory is read from its default environment.
- Tested on Windows with DSH Desktop 0.4.0-rc.1. DSH 0.3.x is no longer supported.
- This repository is the `@local/session-delete` plugin package itself: its manifest is at the repository root.

## What it adds

- **Delete conversation permanently** in a conversation's sidebar menu.
- **Delete workspace permanently** in a workspace's sidebar menu. It replaces DSH's built-in non-destructive **Delete workspace** entry.

Each action shows a preview and asks for confirmation. The confirmation expires after two minutes and is invalidated when the selected history changes. Only confirm when you intend to remove the data: the action is permanent.

## Install

Add this repository as a local plugin in DSH Desktop (**Plugins → Add plugin**) on a DSH 0.4 profile and enable it. The plugin has no settings and runs no external service.

## Safety and limits

See [docs/DETAIL.md](docs/DETAIL.md) for what is removed, what is kept and the confirmation rules. The plugin cannot undo a deletion, erase provider-side data or remove operating-system backups.

## License

MIT. See [LICENSE](LICENSE).
