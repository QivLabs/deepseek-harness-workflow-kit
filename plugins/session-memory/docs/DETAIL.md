# Session memory

Session memory has two separate stores. **Saved memory** is the original collection of short, editable notes; the user manages it with `/memory` and `/lesson`. **Auto memory** is a separate, project-only collection of assistant-learned Markdown notes managed by the assistant with `auto_memory_read`, `auto_memory_save` and `auto_memory_forget`. Auto memory never writes into saved memory or the global user scope.

A note can be outdated or wrong. Verify it against the current request and the project before acting. Avoid secrets, personal details, guesses, temporary errors and facts already available from the source or Git history. The credential check catches only common patterns.

## Session controls

Run `/memory status` to see the requested mode and effective access for the current session. It does not read note contents. Use one of these commands to change the setting.

| Command | Prompt context and listing | Saving, editing, rating and clearing |
| --- | --- | --- |
| `/memory on` | Saved notes + auto index enabled | Allowed when the sandbox permits writing |
| `/memory readonly` | Saved notes + auto index enabled; auto read allowed | Writing blocked |
| `/memory off` | Disabled | Blocked |

New conversations default to `on`. Resuming a conversation restores its last recorded memory mode from DSH command acknowledgements. If replay fails, the plugin defaults to `off` for that conversation. Use `/memory status` to check and `/memory on` to opt back in.

Subagents have memory disabled. A read-only sandbox, unavailable or unknown policy, and active or pending Plan Mode cap access at `readonly`. Plan Mode is resolved from the Agent's preset group, so the cap follows the mode shown for that conversation. Writes require a local working directory and either `workspace-write` or `danger-full-access`. Remote workspaces do not inject local notes. The plugin cannot infer a read-only request from prose. Select `/memory readonly` or `/memory off` to enforce that choice in an otherwise writable session. In `readonly`, `auto_memory_read` stays available while `auto_memory_save` and `auto_memory_forget` are hidden and refused. In `off`, all auto-memory tools and context are hidden and refused.

Turning memory off or switching folders retires this plugin's named runtime reminders from the active model history. With memory enabled the new folder can still receive global preferences and notes shared by the same repository. The original log stays on disk. A copy in a regular message, tool result or summary can still go to the provider. Use a fresh conversation for strict separation.

## Commands

```text
/memory
/memory list
/memory status
/memory off
/memory readonly
/memory on
/memory add <user|project> [type=<type>] <text>
/memory replace <user|project> <n> <text>
/memory useful <user|project> <n>
/memory remove <user|project> <n>
/memory clear <user|project>
```

Use `/memory` to list both saved-memory scopes and the auto-memory index. Saved entries start at 1. List the scope again before every replacement, removal, rating or clear. For project notes, `/lesson` also works. Adding a new note requires no listing. For example, `/memory add project type=reference Release notes live in the customer portal` creates a reference. Types are `user` for personal working preferences, `feedback` for confirmed corrections, `project` for decisions and `reference` for external sources. The default type matches the chosen scope. Numbered commands and `/memory clear` affect only saved memory; auto memory is changed through its tools.

Each entry shows its UTC update date and the number of explicit usefulness marks. Entries without a valid date show `unknown`. Use `/memory useful project 2` to mark the second project note useful. Ratings stop at 999. Reading a note never increments this count. A rating leaves the text update date and entry order unchanged.

```text
/lesson
/lesson <text>
/lesson replace <n> <text>
/lesson remove <n>
/lesson clear
```

The lesson shortcut operates on the same project list. New lessons have type `feedback`. Clearing project memory affects all worktrees sharing the repository. Clearing user memory affects all projects in this DSH home. Deleting a conversation leaves both scopes intact.

## Storage and limits

- Each scope holds up to 12 entries of up to 240 UTF-16 code units each. A full scope rejects new entries until you remove or replace one.
- Adding duplicate text ignores case and repeated whitespace, preserves the existing rating and moves the entry to the end. Replacement appends the corrected note and keeps the previous type unless a tool specifies a different one. New text starts with no ratings.
- The plugin adds both nonempty lists to the prompt when context is enabled. Empty stores contribute no prompt text.
- Global notes live in `session-memory/user.json` under the DSH home. Project notes live in `session-memory/projects/<sha256>.json`. Files contain plain text in JSON, limited to 64 KiB each.
- Git subdirectories and linked worktrees share a key derived from the canonical Git common directory. Outside Git or without a usable Git executable, each canonical folder has its own key. Windows keys ignore case. Scope results are cached for up to 30 seconds.
- Legacy `project-lessons/<folder-hash>.json` notes appear as feedback when the merged list fits. Reading merges in memory only. A successful project edit persists the merged notes before removing the old file. If the combined list exceeds 12 entries, the old file stays separate and project clearing is blocked until the entries fit.
- A write uses an exclusive `session-memory/.write.lock` directory and an atomic file rename. A competing writer gets a busy error and can retry. If DSH crashes during a write, close all DSH processes and verify that the empty lock directory is stale before removing it. The plugin never takes over a lock automatically.
- Tool replacements check the last prompt snapshot under the write lock. Numbered commands and clear require an explicit listing and compare it with the current entries under the same lock. A successful edit invalidates that scope's listing. Run `/memory` again after a change or an error to see the current order. An external program that edits files directly does not honor the plugin lock.
- The plugin rejects symlinked storage directories and oversized, malformed or multi-link files. Keep the DSH home private. These controls govern the memory plugin only. Other applications and trusted plugins with filesystem access can still read local files.

## Auto memory

Auto memory is scoped to one repository or folder and lives under `session-memory/auto/<project-key>/` beside the saved stores. Each project has a generated `MEMORY.md` index and one Markdown note per topic under `topics/<id>.md`. Notes have simple frontmatter (`id`, `type`, `title`, `description`, `modified`). The same canonical Git common directory that unifies linked worktrees for saved project memory also selects the auto-memory directory. Outside Git or without a usable Git executable, the canonical folder is its own scope.

The automatic prompt contains a guide and one index line per topic with the id, type, title, optional explicit summary and date. Missing descriptions use the title. Recognizable legacy body excerpts are omitted. Treat titles and summaries as model-visible data. The assistant can request full text using `auto_memory_read`. The index limit is 200 lines or 25 KiB (25,600 bytes). A save exceeding either limit is rejected before the topic changes.

`auto_memory_save` accepts a required title (120 characters) and content (8 KiB UTF-8), an optional one-line description (180 characters), type (`user`, `feedback`, `project` or `reference`) and lowercase id. The default type is `feedback` for a new note. An omitted type on update preserves the existing type. Omit the id for a generated one. Conflicting normalized titles, bodies and ids are rejected. No different topic is merged or deleted to resolve a collision.

Read the topic with `auto_memory_read` before updating by id or deleting with `auto_memory_forget`. A read or successful save records the revision for that session and project. The writer compares it under the lock. A stale or unseen version requires a fresh read. Checking the summary alone is insufficient.

Topics are authoritative. An invalid index destination blocks edits. If publishing `MEMORY.md` fails after a topic change, the response reports the committed change and the index failure. Check disk access and run `/memory` in writable mode to rebuild. A writable prompt refresh can also reconcile the cache. Read-only mode builds context from topics without repairing files. After a crash check the write lock as described above. Keep independent backups.

At prompt refresh the plugin retires outdated named reminders, including changes by another session. Original logs and copies in messages, summaries and tool results remain. In-flight requests cannot be recalled.

## DSH integration

Enable the `@local/session-memory` bundle in the DSH profile. The host provides `commands`, `sessionPersistence` and `systemPrompt`. The optional `workingDirectory` service supplies the effective project directory. The plugin falls back to the session folder when this service is absent.

With DSH 0.3.0-rc.3, the plugin uses `tools.include` for agent-specific visibility. Only the auto-memory tools are exposed to the model: `auto_memory_read` (available in effective mode `on` or `readonly`), `auto_memory_save` and `auto_memory_forget` (both only in `on`). They operate on the current project directory and recheck mode and directory at execution. The earlier model-facing `save_memory` and `save_project_lesson` tools are no longer exposed, so the assistant cannot add to curated memory by mistake; the user keeps `/memory` and `/lesson` for explicit editable notes, and the saved stores are unchanged.

The slash commands work without the tools service. The internal `sessionMemory` service exposes `read`, `scopeFor`, `autoIndex` and `autoRead` for trusted read-only host integrations. Curated mutations go through the guarded user commands; auto-memory mutations go through its guarded tools.
