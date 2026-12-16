# Manual installation and developer reference

> This guide covers direct links to a checkout. For the self-contained preview installer see the [quick start](../README.md). Never install the same bundle twice. Read [known limitations](LIMITS.md) before enabling optional plugins.

Three independent, unofficial plugins for **DeepSeek Harness Desktop 0.3.0-rc.3**. They are not affiliated with or endorsed by DeepSeek. Install only the capabilities you need.

| Plugin | What it adds | First check |
| --- | --- | --- |
| [Session Commands 2.3.0](../plugins/session-commands/docs/DETAIL.md) | Workflow actions, task continuity, skill selection, verification reminders, team roles, MCP discovery, Windows Git Bash integration and selective file undo | `/continuity status` |
| [Session Memory 2.3.0](../plugins/session-memory/docs/DETAIL.md) | User-managed saved notes plus a separate project-only auto memory index with on-demand topics | `/memory status` |
| [Session Delete 1.1.2](../plugins/session-delete/docs/DETAIL.md) | Permanent removal of a conversation tree or registered workspace and its owned conversations after preview and confirmation | Inspect the menu on a disposable workspace |

The bundles use the host's permissions. Session Commands includes a Windows Git Bash adapter that can adjust the host's Standard, PTC and Cordis presets; the Git executable itself, personal skills, provider configuration, MCP server and browser are not bundled. Git enables repository-wide memory and native worktrees. Without it, memory uses the exact local folder. Browser checks require a configured Playwright server. Each plugin runs trusted code on your machine. Review it before installation.

## Install from a local folder

1. Download and extract the source archive, or clone this repository. Keep the directory in a stable location.
2. In DSH Desktop, open **Plugins > Add plugin**. Choose an individual folder under `plugins`, for example `plugins/session-commands`. It contains the plugin's `package.json` and `cordis.patch.yml`.
3. Repeat for other plugins if needed. Restart DSH and open a fresh session. Try the checks in the table above.

Use the plugin manager to disable or remove bundles installed through the UI. Reload the desktop app to restore the native workspace menu. Removing a plugin does not erase its notes, logs or backups. Installing Session Delete replaces the built-in non-destructive workspace removal item with a **permanent deletion** action. Back up important history before enabling it.

## Alternative profile installer

Use Node.js 24 and a profile already initialized by DSH. Close DSH before applying changes. Run the following commands at the repository root. Replace the quoted placeholder with the **absolute path of the profile directory** containing the `package.json` with `dsh.profile.bundles`. This can be a custom profile under a different home. Spaces and Unicode are supported.

```sh
node tools/profile.cjs "<absolute-profile-directory>" session-commands session-memory
node tools/profile.cjs "<absolute-profile-directory>" session-commands session-memory --apply
```

The first command previews the changes. Add `session-delete` explicitly if you want permanent deletion. The installer keeps existing profile fields, adds local `link:` dependencies and creates directory links under `node_modules/@local`. It never replaces an existing unrelated bundle, dependency or link. Keep the checkout in place. Do not mix installation methods for the same bundle. Close other installers and profile editors first.

### Remove or roll back

```sh
node tools/profile.cjs "<absolute-profile-directory>" --remove session-memory
node tools/profile.cjs "<absolute-profile-directory>" --remove session-memory --apply
node tools/profile.cjs "<absolute-profile-directory>" --rollback "<backup-name>"
```

Run the last command only to undo a specific applied operation. Use the exact `.dsh-profile-backup-...` directory name printed by that operation. Backups contain the previous profile manifest and must stay private. Rollback restores the original manifest bytes and removes or recreates selected links. Apply stacked installation rollbacks newest first. Recreated links get new identities. Older backups referring to the original links may subsequently be refused.

A changed profile, a changed backup or an unexpected link can block rollback. Preserve both versions and compare them locally before reconciling changes. Backup directories are retained. The installer serializes its own edits using `.dsh-profile.lock`. A crash or outside filesystem change can leave a lock, an extra link or an incomplete cleanup. Inspect the profile and verify no installer is running before removing a stale empty lock.

## Daily use

- Use `/clear` to start a new empty conversation in the same window without summarizing or deleting the old one. Use `/compact` to compact eligible older messages while keeping a recent tail; this can use model tokens. Use `/autocompact off` to disable only the extra session threshold.
- Use **Workflow actions** in the Session panel, or the compact **Actions** button when the panel is hidden or does not fit. Both call the same Host commands described in [Session Commands](../plugins/session-commands/docs/DETAIL.md#workflow-actions-in-the-session-panel).
- Use `/checkpoint` before editing, `/changes` to inspect tracked files, then `/undo 1` to preview one file. Confirm with the displayed `/restore` command within two minutes. Shell commands and edits by other agents are outside this feature.
- Use `/roles status` to see role names and native worktree availability. Worktrees share Git metadata. They are not sandboxes.
- Use `/mcp-tools` for native loaders. [Enable on-demand loading](../plugins/session-commands/docs/DETAIL.md#mcp-and-browser-checks) by editing one field in the existing stdio client configuration. No new overlay is required.
- Use `/memory readonly` for context without saving or `/memory off` to stop note injection and retire earlier memory reminders from the active conversation. Ordinary messages and summaries may still carry copied text. Saved notes are local plain-text JSON; auto memory is separate, project-only Markdown. List saved notes with `/memory` before each numbered edit or clear. The assistant manages auto memory through its tools. Keep personal information and secrets out of both stores.

## Windows Git Bash integration

On Windows, Session Commands includes an adapter for Git for Windows. It looks for `Git\bin\bash.exe` in the standard system and per-user installation directories. In a local `danger-full-access` session using the Standard, PTC or Cordis preset, the bash tool uses Git Bash when the executable is found. Workspace-write, read-only and remote sessions keep the native sandboxed PowerShell executor. Sessions using other presets keep their host configuration. The adapter also limits skill catalog descriptions to 96 characters by default for the Standard, PTC and Cordis presets. Git for Windows is not bundled. Commands still run with the permissions and sandbox policy granted by DSH; Git Bash is not a security boundary.

## Backup and recovery

Close DSH. From the extracted distribution, run `node tools/make-recovery.cjs --profile "<absolute-profile-directory>" "<new-absolute-directory>"`. The generator verifies local links against the source profile and uses the helpers supplied with the distribution. Format 2 records which bundles to activate. Read the [recovery guide](../tools/recovery-guide.md) before restoring or choosing `--extended`. Keep the generated kit private.

The profile installer, MCP configuration helper and recovery scripts are the utilities in `tools`. The bundles still run trusted code with your account permissions. Review the files before installing them.

## License

[MIT](../LICENSE)
