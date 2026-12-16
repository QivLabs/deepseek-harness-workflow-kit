# DeepSeek Harness Workflow Kit

**Local workflow plugins for DeepSeek Harness Desktop.** Add selective undo, task continuity, verification guidance, project memory and deliberate session cleanup to DSH without running another server.

The kit is an independent, MIT-licensed community project. It is not affiliated with or endorsed by DeepSeek.

> **Status:** preview software, tested on Windows with DSH Desktop **0.3.0-rc.3**. Keep backups and try it in a disposable workspace first. See [Known limits](docs/LIMITS.md).

## How it works

DeepSeek Harness exposes commands, prompt context, tool execution, filesystem events and session storage to local plugins. Workflow Kit provides three local Cordis plugins that use those extension points inside the DSH process:

| Plugin | Default | What it does |
| --- | --- | --- |
| [Session Commands](plugins/session-commands/docs/DETAIL.md) | Installed | Snapshot-aware file undo, continuity after compaction, verification hints, design modes, skill routing, team-role hints, MCP discovery and Windows Git Bash integration |
| [Session Memory](plugins/session-memory/docs/DETAIL.md) | Optional | User-managed notes plus a separate assistant-managed Auto Memory store for each project |
| [Session Delete](plugins/session-delete/docs/DETAIL.md) | Optional | Permanently removes a confirmed conversation tree or registered workspace |

There is no background service or external account. The plugins observe the active DSH session and add a small amount of context to model requests. They inherit the permissions of the DSH process; they do not expand them.

A simplified request flow looks like this:

```text
your message
   -> DSH session
   -> plugin hooks supply task context, design direction or a selected skill
   -> model chooses tools
   -> DSH applies its sandbox and permission checks
   -> plugin observers record eligible edits and shell results
   -> turn end: optional verification reminder or compaction request
```

### 1. Selective undo with checkpoints

Session Commands keeps a temporary, in-memory snapshot of eligible files as the model edits them through DSH's native `write`, `edit` and `apply_patch` tools.

1. In an idle, writable local session outside Plan Mode, run `/checkpoint`.
2. Ask DSH to make changes. Each eligible native edit is observed from that session.
3. Run `/changes` to see tracked files and skipped observations.
4. Run `/undo <number>` to preview restoring one file. Nothing is written yet.
5. Copy the displayed `/restore <confirmation>` within **120 seconds**. Use `/restore cancel` to discard the preview.

Restoring a file created during the checkpoint deletes it. Restoring a deleted file recreates it. A restore rechecks the file version and the preview before writing and aborts if the file changed in the meantime.

A checkpoint holds at most **24 files of 256 KiB each**. Shell commands, other agents, external programs and Git history are outside its scope. Restarting DSH clears checkpoints. The Session panel and the compact **Workflow actions** menu expose the same commands and reject stale selections.

### 2. Continuity, compaction and verification

Long conversations can be compacted by DSH. Session Commands can keep the task's direction visible across that boundary without replacing DSH's compactor:

- `/continuity status` shows the current note state.
- `/continuity pin <note>` keeps one short constraint in the plugin's context.
- `/continuity reset`, `off` and `on` control or clear that context.
- `/compact` remains DSH's compaction command. `/autocompact 200k` adds an extra idle threshold; `/autocompact off` disables only that extra threshold. Both use the native compactor.

After native edits, the plugin records which files changed and which test, build or lint commands ran. If a verification gap remains, it can add one reminder at the end of the turn. The check is advisory: it compares working directories and common module arguments, rejects dry runs and known non-test commands, and treats empty, failed, interrupted or unknown results separately. It cannot prove that a wrapper tested everything. **Check the actual suite, scope and exit code yourself.**

`/design auto|match|adapt|free` sets how closely UI work should follow a supplied reference. `/design` guidance never grants permission to edit files: it still applies when a request only asks for analysis or forbids writes. Plan Mode, read-only sessions and subagents suppress verification follow-ups, while DSH itself enforces the write restriction.

### 3. Skills, roles, MCP and browser checks

- **Skill routing:** before a step, the plugin may select one installed skill whose instructions match the request. Short progress-only questions do not trigger routing, and a skill body already visible in the active conversation is not inserted again. A skill is only a suggestion; DSH's native skill tool remains authoritative.
- **Team roles:** `/roles on` shows how to name native subagents such as `kit-explorer`, `kit-reviewer`, `kit-researcher`, `kit-tester`, `kit-debugger`, `kit-frontend-qa`, `kit-implementer` and `kit-worktree`. Role guards restrict tools by role. `/roles status` checks availability.
- **MCP on demand:** `/mcp-tools` lists native loaders exposed by the host. Loading a server's tool list on demand reduces prompt context but does not start a missing server.
- **Frontend audit:** `check_frontend` uses Playwright MCP to measure common widths at normal and 200% text size. It reports layout issues such as horizontal overflow and clipped text. Contrast, visual fidelity and interaction behavior still need human review.
- **Windows Git Bash:** in eligible full-access local sessions using the Standard, PTC or Cordis preset, the plugin can route the bash tool through Git for Windows when it is installed in a standard location. The adapter is not a sandbox; DSH's permission policy still applies. Git is not bundled.

### 4. Memory: curated notes and Auto Memory

The optional Session Memory plugin keeps two separate stores under `~/.dsh/session-memory/`:

- **Saved memory** is plain-text JSON that you manage explicitly. `/memory` lists user and project notes. Use `/memory add`, `replace`, `useful`, `remove` and `clear` with the matching scope. `/lesson` is a shortcut for project feedback. Lists are numbered from 1; list again before each numbered edit.
- **Auto Memory** is project-only Markdown under `auto/<project-key>/`, with a generated `MEMORY.md` index and individual notes in `topics/`. The assistant uses `auto_memory_read`, `auto_memory_save` and `auto_memory_forget`; the first is available in read-only mode, while the write tools require writable memory.

New conversations start with memory **on**. `/memory readonly` still supplies notes as context but blocks writes; `/memory off` hides note context and tools for the session. Active or pending Plan Mode, a read-only sandbox and subagents also prevent writes. Updates check the revision that was last shown or read, and writes use a lock plus atomic replacement. Memory files can contain sensitive text, so keep them private and never put secrets in notes.

### 5. Permanent session deletion

The optional Session Delete plugin adds **Delete conversation permanently** and replaces the workspace menu's non-destructive **Delete workspace** with **Delete workspace permanently**. Each action opens a preview and asks for confirmation; the confirmation expires after two minutes and is invalidated if the selection changed.

Deletion closes the selected open conversations, acquires DSH's JSONL writer locks, then rechecks the preview before removing only those conversations, their subagent trees, projection cache entries and exclusively referenced artifacts. It does not remove the source folder, notes, backups or unrelated workspaces. DSH's built-in workspace removal only unregisters a workspace; `/clear` only opens a new blank conversation and keeps the old one. Use Session Delete when data must actually be removed.

## Commands at a glance

| Command | Purpose |
| --- | --- |
| `/checkpoint [status \| reset \| off]` | Start, inspect or discard a session checkpoint |
| `/changes`, `/undo <n>`, `/restore <confirmation>`, `/restore cancel` | Inspect, preview, apply or cancel selective undo |
| `/continuity [status \| pin <note> \| reset \| off \| on]` | Manage task context carried across compaction |
| `/autocompact [tokens \| off]` | Set or disable the optional extra compaction threshold |
| `/clear` | Open a new blank conversation; the old conversation remains |
| `/design [auto \| match \| adapt \| free]` | Choose a design-following direction for UI work |
| `/roles [status \| on \| off]` | Inspect or toggle native team-role guidance |
| `/mcp-tools` | List on-demand MCP loaders visible to this agent |
| `/memory`, `/memory status`, `/memory on`, `/memory readonly`, `/memory off` | List notes or control effective memory access |
| `/memory add <user\|project> [type=<type>] <text>` | Add a curated note |
| `/memory replace <user\|project> <n> <text>` | Correct a numbered note |
| `/memory useful <user\|project> <n>`, `/memory remove ...`, `/memory clear ...` | Rate, remove or clear curated notes |
| `/lesson [text]` | List or add project feedback notes |

`/compact` and `/plan` are DSH commands, not replacements supplied by this kit. See the [Session Commands reference](plugins/session-commands/docs/DETAIL.md) for exact syntax and edge cases.

## Install on Windows

**Requirements:** Windows with DSH Desktop 0.3.0-rc.3 for the tested path. The interactive installer uses the DSH Electron runtime, or Node.js 24 if it falls back to a terminal command. Git for Windows is optional (needed for native worktrees and the Git Bash adapter). Playwright MCP is optional for `check_frontend`.

1. Clone the repository somewhere stable:

   ```sh
   git clone https://github.com/QivLabs/deepseek-harness-workflow-kit.git
   cd deepseek-harness-workflow-kit
   ```

2. Start DSH once so it initializes `~/.dsh/profiles/desktop`, then close DSH.
3. Run **Start.cmd** and choose the plugins. Use `I` for Session Commands, `M` to add Memory, `D` to add Delete, or `A` for all three. Review the preview and type `YES` only if the paths and changes look right.
4. Restart DSH and open a fresh conversation. Try `/checkpoint status` (Session Commands) or `/memory status` (Session Memory).

From a terminal with Node.js 24 you can preview and apply the default Session Commands installation instead:

```sh
node setup.cjs
node setup.cjs --apply
```

Add `--with-memory` and/or `--with-delete` to either command to include the optional plugins. To target a different initialized profile, put `--profile "<absolute-profile-directory>"` before the other arguments. Setup copies the selected plugin files into the profile, links them under `node_modules/@local`, and prints the backup name used for rollback. It does not download dependencies or modify your project files.

The installer and launcher are convenience tools for this repository. You can also install individual plugin folders through **DSH → Plugins → Add plugin** or manage direct checkout links with the [alternative installer](docs/MANUAL.md#alternative-profile-installer). Do not mix installation methods for the same bundle.

## Backup, recovery and removal

Close DSH before changing the installation. Keep the backup name printed by setup.

- **Roll back an install, upgrade or removal:** `node setup.cjs --rollback "<backup-name>"`. The installer verifies the current manifest and links first; rollback is refused if they changed. Backups contain private profile settings and must stay private.
- **Remove the kit:** preview with `node setup.cjs --remove`, then apply with `node setup.cjs --remove --apply`. Add `--with-memory` or `--with-delete` to restrict removal. Notes and conversation logs stay on disk.
- **Create a recovery kit:** from the extracted/downloaded source run `node tools/make-recovery.cjs --profile "<absolute-profile-directory>" "<new-absolute-directory>"`. The generated private folder contains a checksummed manifest, the active plugin files and a restore script. Recovery installs missing files into a target profile after verification; it does not contain conversations, notes or backups and does not delete extra plugins.
- **Diagnose:** `node setup.cjs --diagnose` prints the kit version, active plugins and link type. Run it with Node.js 24; Desktop version detection works inside the DSH Electron launcher.

The [setup guide](docs/SETUP.md) covers profiles, upgrades, rollback and detailed removal. The [recovery guide](tools/recovery-guide.md) explains how to preview and apply a restore.

## Privacy, permissions and limits

- Everything runs locally. The plugins add their own context to the requests DSH already sends to your configured model provider; the kit does not send telemetry or run an external service. Treat notes, prompts and pins as model-visible data.
- DSH's sandbox, permission profile and Plan Mode remain authoritative. A plugin guard is an additional workflow rule, not a security boundary. Review the plugin source before installing it.
- Checkpoint undo is limited to observed native file edits and is lost when DSH restarts. Keep independent backups of important work.
- Verification reminders are heuristics and can miss wrappers or nonstandard command output. They do not run tests themselves.
- Session Delete permanently removes confirmed local DSH history. Back it up first and test it in a disposable profile. It cannot erase provider-side data or operating-system backups.
- On the tested Windows runtime, read-only PowerShell can display some non-ASCII characters incorrectly. Use DSH's native file read for Unicode content.
- The tested platform is Windows with DSH Desktop 0.3.0-rc.3. macOS, Linux and other DSH versions remain unverified. See [Known limits](docs/LIMITS.md) for the full list.

## Repository layout

```text
plugins/session-commands/   Rewind, continuity, verification guidance, design, roles, MCP, shell adapter
plugins/session-memory/     Curated notes and project Auto Memory
plugins/session-delete/     Permanent conversation/workspace deletion
setup.cjs, Start.cmd        Preview installer and Windows launcher
tools/                      Direct installer, recovery generator, restore helper and MCP helper
docs/                       Setup, manual, limits and Chinese overview
```

The three plugins are independent ESM bundles. Each has its own `package.json`, `cordis.patch.yml`, host code, client UI where needed and documentation. The installer copies only an explicit allowlist of files; recovery validates those files with SHA-256 before restoring them.

## Documentation

- [Setup, removal and recovery](docs/SETUP.md)
- [Manual installation and developer reference](docs/MANUAL.md)
- [Known limits](docs/LIMITS.md)
- [Session Commands](plugins/session-commands/docs/DETAIL.md)
- [Session Memory](plugins/session-memory/docs/DETAIL.md)
- [Session Delete](plugins/session-delete/docs/DETAIL.md)
- [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [简体中文 overview](docs/ZH.md)

## License

[MIT](LICENSE)
