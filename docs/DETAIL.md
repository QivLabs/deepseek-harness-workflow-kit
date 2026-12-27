# Delete a conversation or workspace permanently

Session Delete 1.1.2 is optional. Its local JSONL integration was exercised with DSH Desktop 0.4.0-rc.1 on Windows. Recovery preserves its opt-in state.

Open the sidebar menu on a conversation or workspace. Each menu has one delete action. In the workspace menu, that action replaces DSH's built-in `Delete workspace` entry, which only unregisters the workspace and leaves its logs behind. Reload DSH after disabling this plugin to restore the built-in entry. The preview shows how many conversations will be removed and how many of those are open. Cancel to leave the data untouched. Confirmation expires after two minutes. If selected history changes, open the menu again.

- **Delete conversation permanently** removes only that conversation and its subagent tree. Its workspace registration stays, even when the workspace is left with no conversations.
- **Delete workspace permanently** removes only that workspace registration and the conversations returned by that workspace's own `sessionIds`, including archived members and their subagent trees. It does not remove other workspaces or conversations merely because they use the same folder. Ungrouped and detached conversations stay.

There are no folder-wide, ungrouped-only or whole-DSH delete actions. Conversations outside the selected object are not removed. Session memory is independent of workspaces and is not removed by this plugin; list saved notes with `/memory` before clearing a scope with `/memory clear user` or `/memory clear project`. Auto Memory topics require a separate read and forget operation.

Use the explicit DSH actions for permanent removal. The built-in workspace action can leave history ungrouped. The separate Session Commands plugin's `/clear` starts a new empty conversation in the same window; it keeps the previous conversation and its log, so use these delete actions when a conversation must be removed permanently.

The preview flushes queued log writes. After closing the selected conversations, the plugin acquires DSH's JSONL writer locks and rechecks the confirmation deadline, every revision, log location and selection before removing any file. If another writer owns a log, the selection changes or shutdown saves new content, the request stops. Reopen the menu and review a fresh preview. A conversation can be closed even when its log is retained.

The host attempts to close open conversations first. A conversation that stays live blocks removal. Deletion covers each selected conversation's JSONL directory, its projection cache entry, archive and pin state, now-empty session bucket, and `artifacts/<session-id>`. A failed removal or incomplete cleanup can leave data behind. If any conversation in a workspace is skipped, the workspace registration stays. Review the notification before retrying.

Content-addressed attachments are removed only when they were referenced by a selected conversation and no remaining stored conversation references them. They are retained when shared or when remaining logs cannot be read completely. The derived image cache, source directories, authored tests, repository guidance, unrelated files, backups, session memory and manually named Playwright files outside the conversation area remain untouched. This action is local to DSH. It does not erase provider data or operating system backups.
