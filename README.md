# Session Delete for DeepSeek Harness

Optional local plugin for DeepSeek Harness Desktop that permanently deletes one conversation tree, including its subagent and side-conversation descendants, or one registered workspace and the conversations it owns. Every action starts with a preview and an explicit confirmation. Local session memory, backups and source folders stay separate.

## Compatibility

- `engines.dsh` is `^0.4.0-rc.1`. Version 1.2.0 uses the DSH permanent-deletion API (`workspaceRegistry.deleteSession()`).
- Tested on Windows with DSH Desktop 0.4.0-rc.1 and its default JSONL session store. DSH 0.3.x is not supported.
- This repository is the `@local/session-delete` plugin package itself: its manifest is at the repository root.

## What it adds

- **Delete conversation permanently** in a conversation's sidebar menu. It removes the conversation and its subagent and side-conversation descendants.
- **Delete workspace and conversations permanently** in a workspace's sidebar menu. It removes the workspace registration and its owned conversations. DSH's built-in non-destructive **Delete workspace** entry stays in place; use that one only to unregister the workspace and keep the logs.

Each action shows how many conversations are involved and how many are open. Confirmation expires after two minutes and is invalidated when the selected history changes. Only confirm when you intend to remove the data: the action is permanent.

The host delegates deletion to DSH, then separately cleans derived data that the deletion API does not cover: the projection-cache entry, session artifacts, empty JSONL buckets and unreferenced attachments. Shared attachments are retained. See [docs/DETAIL.md](docs/DETAIL.md) for the exact scope and the live-session compatibility note.

## Install

Add this repository as a local plugin in DSH Desktop (**Plugins → Add plugin**) on a DSH 0.4 profile and enable it. The plugin has no settings and runs no external service. After an in-place update, refresh the DSH window once so updated client menu registrations are loaded.

## Tests

```sh
node --test tests/host.test.js tests/client.test.js
```

The suite covers subagent and side descendants, official deletion calls, workspace partial failure, shared-attachment cleanup, confirmation expiry/change/concurrency, the live-session release bridge, and client menu/error behavior.

## Safety and limits

See [docs/DETAIL.md](docs/DETAIL.md) for what is removed, what is kept and the confirmation rules. Extra attachment and artifact cleanup applies to JSONL log locations; native session deletion still works on other backends. The plugin cannot undo a deletion, erase provider-side data or remove operating-system backups.

## License

MIT. See [LICENSE](LICENSE).
