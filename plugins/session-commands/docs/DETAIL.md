# Session commands

This bundle targets DeepSeek Harness Desktop 0.3.0-rc.3. Install the plugin directory through **Plugins > Add plugin**. Start a new session. See Windows Git Bash integration below for the shell and preset changes.

## Commands at a glance

| Command | Effect |
| --- | --- |
| `/clear` | Start a new empty conversation in the current DSH window. The previous conversation stays in history. |
| `/autocompact [tokens \| off]` | Show, set or disable the extra idle threshold. |
| `/continuity [status \| pin <note> \| reset \| off \| on]` | Inspect or control the task context after compaction. |
| `/roles [status \| on \| off]` | Inspect available roles or toggle delegation suggestions. |
| `/mcp-tools` | List native on-demand loaders visible to this agent. |
| `/design [auto \| match \| adapt \| free]` | Set how closely UI work follows a design reference. |
| `/checkpoint [start \| status \| reset \| off]` | Track future native edits or discard the current checkpoint. |
| `/changes` | List candidate files, their numbers and skipped observations. |
| `/undo <number>` | Preview the effect on one file. |
| `/restore <confirmation>` or `/restore cancel` | Confirm the latest preview or cancel it. |

The separate Session Memory plugin owns `/memory` and `/lesson`. DSH still owns `/compact` and `/plan`.

`/clear` is a Client command action, not a Host compaction command. In the chat it runs the same Workspace navigation as **New Session**: it creates or reuses the blank Session for the current Workspace and opens it. The previous conversation stays in the sidebar and its log is unchanged, including its messages. Checkpoints remain volatile. No summary is generated and no model tokens are used. `/compact` remains the command for summarizing older history. A raw Host call to `/clear` returns a usage message instead of compacting.

## Workflow actions in the Session panel

This release adds a **Workflow actions** section to the right-hand Session panel, immediately below Environment. The buttons call the same Host commands listed above; they add no new permissions or separate state. When the Session panel is hidden or the window is too narrow to dock it, a compact **Actions** button appears in the composer's tool row. It opens the same controls above the composer in a document-level popover. The trigger is hidden while the docked or overlay Session panel shows the section, and on a blank New Session where there is no active conversation to act on.

- **Checkpoint & undo** — Start tracking before editing. **Changes** distinguishes inactive, empty and skipped states. Each list has a two-minute lifetime. The host binds a selection to its current checkpoint and revision. The panel compares path, action and row with the fresh preview. Read the operation before confirming, especially **Delete new file**. Cancellation, expiry or a rejected selection requires refreshing the list. **Discard** ends tracking after confirmation.
- **Memory** - **On**, **Read-only** and **Off** run `/memory on`, `/memory readonly` and `/memory off`. **Notes** runs `/memory` and lets the command list the notes in the conversation. These modes affect only the separate Session Memory plugin: On means notes are injected and saved; Read-only means notes are injected but saving is blocked; Off disables both for the Session Memory plugin. They do not unload DSH, pause the agent, or disable other plugins. The section says this inline and highlights the selected mode after a command. The separate Session Memory plugin must be active for these buttons.
- **Continuity** - type a short constraint and press **Pin** (or Enter) to run `/continuity pin <note>`. **On** and **Status** run directly; **Off** and **Reset** ask for confirmation because they clear this plugin's earlier context for the session. The input is not saved anywhere; only the successful pin goes through the Host command. The selected On/Off mode is highlighted after a command.
- **Team roles** - **On**, **Off** and **Status** run `/roles` with the same argument. The selected mode is highlighted after a command. Use the conversation output for the full role list.

The section reads command results from the Client's remote command call and displays a compact status inline. The conversation keeps the full command result. If a command fails, the inline message shows the error returned by the Host. Mode highlights are remembered while the page stays loaded and are updated from command responses; after a page reload, press **Status** to read the Host state again. The section reloads only when DSH reloads its client modules; the Host commands remain available through `/...` at all times. The compact popover closes with Escape (returning focus to **Actions**) or an outside click, traps Tab within its controls, and is positioned inside the viewport down to 360px wide.

## Compaction and continuity

`/compact` and `/autocompact` use the native compactor. DSH chooses the eligible older region, keeps a recent tail and flushes the session. A configured summarizer can consume model tokens. `/clear` does not call the compactor: it opens a blank conversation through `uiWorkspace.startSession()`, so no summary or model call is produced. The old conversation remains available in the sidebar.

On DSH 0.3.0-rc.3 the web app mounts the compactor inside each agent preset's isolated group and disables the host-level copy. `/autocompact` and the automatic threshold therefore resolve the compactor with `agentPresets.serviceFor(agent, 'compaction')`, with a root-service fallback for smaller compositions.

For example, `/autocompact 200k` asks for a compaction when the agent becomes idle and measured context reaches 200,000 tokens. The range is 1 through 10,000,000 tokens, with decimal `k` and `m` suffixes. The extra threshold is in memory. `/autocompact off` cancels its pending attempt and leaves the native pressure policy in place. Idle notifications are coalesced during a running attempt.

After a successful compaction, the plugin can show up to six short excerpts from user messages that left the visible context. It prioritizes the initial objective, corrections and recent instructions. Visible duplicates and synthetic follow-ups are excluded. The note can include pending tasks, recently edited file names and verification labels. These excerpts are hints. Long messages can lose detail and old statements may be superseded. Current instructions take priority.

- Pin a short constraint with `/continuity pin Keep the public interface unchanged`. The maximum length is 360 characters. Keep private information out of pins and prompts.
- `reset` clears earlier plugin context. `off` also disables collection. `on` starts fresh. A workspace change clears the old task context.
- Automatic excerpts expire at turn end. Pins last for the open session instance. When resuming, the plugin uses logged control acknowledgements and the unfinished turn to rebuild eligible context. It does not reconstruct pin text, old test results or undo snapshots. An unreadable history disables replay.
- Pin replacement, reset, off and folder changes remove this plugin's named reminders from active model history. DSH keeps the original log. Copies in ordinary messages, summaries or tool results can still reach the provider. Use a new conversation for strict separation.

## Skills and verification

The router considers at most one installed skill for English or Simplified Chinese requests per step. It recognizes common negations, explicit slash requests and analysis-only tasks. Explicit technology names take priority. A single stack inferred from previously observed paths can help with an ambiguous follow-up. Missing, duplicate, disabled, empty, oversized (over 6,500 UTF-16 code units) or untrusted skills leave DSH's decision unchanged. There are no bundled personal skills. The supported lookup roots are the DSH home's `skills` directory and its sibling `.agents/skills` directory.

Short progress questions skip automatic routing. The plugin checks visible skill instructions before injecting them. When a direct model skill call returns the same full rendering already in view, long duplicate bodies are replaced with a short reminder. Explicit slash invocations remain available. Model calls, the host catalog, tool headers and previous messages still count toward context.

Native edits are checked for conflict markers and some JSON and JavaScript syntax errors without running project code. The optional JavaScript parser comes from the host. Output is bounded. The plugin recognizes common standalone test, build and lint commands for Gradle/Kotlin, JS/TS, PHP, Python, Rust and SQL. It distinguishes missing, stale, failed, timed-out, background, unknown and zero-exit results. It filters common planning flags, explicit empty suites and incomplete output, and compares available paths and module arguments. Path arguments to `pytest` and `node --test` limit evidence to those targets; a Node summary that explicitly reports `cancelled 0` can still count as passing. A zero exit alone cannot establish test coverage. Wrappers, shell edits and pipelines can be missed.

At most one combined verification reminder can continue a turn after user input. The reminder grants no permissions and runs no tests by itself. A model continuation may incur costs. Plan Mode, subagents, missing write policy, read-only sessions and recognized analysis-only requests suppress these hints. Plan Mode and checkpoint guards resolve the service scoped to the active Agent preset. Natural language detection is heuristic. Use host permissions to enforce restrictions.

## Team roles and worktrees

`/roles on` adds a delegation hint. Create native subagents with the following names, optionally followed by a numeric suffix such as `-2`. `/roles off` removes the hint. The guards on named agents still apply.

| Name | Scope |
| --- | --- |
| `kit-explorer`, `kit-reviewer`, `kit-debugger` | Inspect files and return findings. |
| `kit-researcher` | Also use the available native web lookup tools. |
| `kit-tester` | Run authorized shell checks. A shell command can change files. |
| `kit-frontend-qa` | Run the layout audit and permitted Playwright discovery, snapshot and screenshot calls. Resize and evaluation are allowed only as children of the active audit. |
| `kit-implementer` | Edit files and run authorized shell commands. |
| `kit-worktree` | Enter a new native worktree from `HEAD` before editing. |

Use **Change requests & worktrees** in DSH to enable native worktree tools when available. Start with `from: HEAD` and omit the name. Existing checkouts are refused. Verify the branch, base and files before integrating changes. After resuming, the plugin needs fresh evidence of an isolated working directory. Retained worktrees may need manual review and cleanup.

A Git worktree separates checkouts. It shares Git metadata and does not provide a security boundary. Host permissions, including writable temporary directories and shell access, still apply. Use an isolated environment for untrusted code. A missing parent, incompatible permissions or Plan Mode limits the named worker. Use ordinary DSH agents for tasks outside these roles.

## MCP and browser checks

On RC.3, set `toolLoading: on-demand` inside the **existing** stdio client's `config` alongside `transport`. Keep server name, executable, arguments, environment and timeouts intact. Cordis can replace a complete config object in an overlay. Edit the existing entry in place. Restore the original field or use `eager` to revert. The kit's `node tools/mcp-on-demand.cjs example` prints only a field and comments. It neither edits configuration nor starts a server.

Use `/mcp-tools` to discover visible `mcp__<server>__load_tools` entries. The host manages loading for each agent. This can reduce tool descriptions in context. It does not guarantee the server process starts later. Avoid sending secrets or private pages to third-party tools.

`check_frontend` requires accessible Playwright MCP tools named `browser_resize` and `browser_evaluate` under server name `playwright`. Load both first. Open an authorized page in a disposable browser. The tool measures widths 320, 360, 768 and 1440 at normal and doubled text size. Set `width` for one sample, `breakpoint` for adjacent samples, or `force` for fresh evidence. Text scaling is a simulation. Review images, interactions, focus order and actual browser zoom separately. A cancelled operation can leave the viewport changed.

Only passing widths are cached for the same stable document and turn. Edits, shell commands and restoration invalidate results. The cleanup hook tracks new temporary screenshot files only in the active profile's `.qa` and `.playwright-mcp` directories. Pre-existing, linked, altered, referenced and presented files are preserved. Interruptions and permission changes can leave files behind.

`/design match` follows a reference closely, `adapt` borrows its hierarchy and `free` uses an original visual direction. `auto` follows the brief. A selected direction remains in context for analysis-only requests or requests that forbid file writes; it never grants write permission.

## Selective file undo

1. In an idle, writable local session outside Plan Mode, run `/checkpoint` before editing.
2. After native `write`, `edit` or `apply_patch` calls, use `/changes`. Review the current diff independently.
3. Run `/undo 1` to see whether the first candidate would be restored, deleted or recreated.
4. Copy the exact `/restore` command from the preview within 120 seconds. Use `/restore cancel` to discard the preview. Check the file if a write was already in progress.
5. Read the file again and rerun relevant tests. Use `/checkpoint reset` to start over or `/checkpoint off` to discard tracking.

Repeated operations within one patch and repeated edits retain the first pre-edit bytes and the latest observed version. The in-memory limit is 24 files of up to 256 KiB each, plus up to 24 transient observations. UTF-8 BOM and CRLF are preserved. Links, multi-link files, binary data, some sensitive paths and unsupported observations are skipped. The sensitive-path filter is incomplete. Keep secrets out of tracked files.

Confirmation rechecks the workspace, mode, current bytes, version, directory identity and host sandbox. A new turn invalidates the preview. Changes to workspace or sandbox discard the checkpoint. External changes may prevent undo. The final filesystem operation still depends on DSH's version checks and is subject to concurrent filesystem changes.

This feature does not undo shell commands, subagent writes or external edits. It does not rewind Git history, remove created directories or restore ACLs and other metadata. Recreated files use default permissions. A restart loses the checkpoint. Keep independent backups.

## Windows Git Bash integration

On Windows, the bundle includes a Git Bash adapter. In local sessions with full access, the Standard, PTC and Cordis presets use Git for Windows when its executable is found under a standard system or per-user installation directory. Workspace-write and read-only sessions, remote workspaces, and other presets keep the host's sandboxed PowerShell executor. If Git for Windows is not found, the host preset behavior is kept. Git for Windows is not bundled. The adapter also limits skill catalog descriptions to 96 characters by default in those presets. Commands still run with the permissions and sandbox policy granted by DSH; Git Bash is not a security boundary.

The bundle also contains `lessons.js`, the legacy standalone folder-lessons helper. It is not loaded or registered by this bundle; use the Session Memory plugin's `/lesson` command instead.
