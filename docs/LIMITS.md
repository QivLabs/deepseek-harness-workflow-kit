# Known limits in this preview

[Quick start](../README.md) · [Technical reference](MANUAL.md)

## Undo only covers observed native edits

- Start a checkpoint in an idle, writable local session outside Plan Mode. It covers future eligible `write`, `edit` and `apply_patch` calls from that session. Shell scripts, other agents, external programs and Git history are outside its scope.
- Each file retains its first pre-edit bytes and most recent observed version. You restore a whole file. For a newly created file this means deletion. Directories, permissions and other metadata are outside the snapshot.
- At most 24 files, up to 256 KiB each, in memory. Restarting, discarding the checkpoint or changing workspace or sandbox can invalidate it. Some paths, binary content and links are skipped. The sensitive-file filter is incomplete.
- Inspect the actual diff separately. A preview describes the action. It expires after 120 seconds and can become invalid sooner. A changed file may prevent restore. Keep independent backups and verify the resulting file.

## Verification reminders need a human check

The checker rejects common listing, setup, dry-run and configuration commands. It considers explicit zero-test messages, output truncation, failures, timeouts, background jobs and test start time. It compares available working paths and common module arguments with observed edits. An exit status cannot prove that a wrapper ran the intended suite. Missing paths, unusual output, custom workspaces and shell changes can mislead it. Check the directory, test count and scope yourself. A single follow-up can consume model tokens.

## Keep conversations separate

Changing notes or pins, resetting continuity, turning off memory or switching folders retires the affected plugin reminders from the active DSH message history. The original log stays on disk. Ordinary messages, model replies, tool results and previous summaries may contain copies that can still go to the provider. `/clear` opens a new blank conversation, not a deletion: the previous conversation and its log remain in history. Start a fresh conversation for strict separation and use Session Delete when removal is intended. Never put secrets into notes, pins or demo files.

## Optional plugins

**Session Memory** stores notes in plain text. Saved memory is user-managed. Auto memory is a separate project-only store of Markdown topics with a generated index: titles and explicit summaries can enter the prompt. The model can also request a full topic by id. Updates and deletion compare a session revision under a write lock. Changes by other sessions are reflected on refresh. In-flight requests cannot be recalled. A save that would exceed 200 index lines or 25,600 bytes is rejected without truncating stored notes. New conversations default to memory on. Resumed conversations restore their recorded setting. List saved notes again before each numbered edit or clear. The plugin refuses a stale list under its write lock.

**Session Delete** changes the workspace menu and permanently removes confirmed data. It requires the tested DSH JSONL writer locks and rechecks the selection after closing sessions. Filesystem failures can still leave partial cleanup. Back up valuable data and test in a disposable profile.

## Windows shell integration

On the tested installation read-only PowerShell displayed some accented characters as question marks. Use native file reads to check Unicode content. The Git Bash adapter applies only on Windows to local full-access sessions using the Standard, PTC or Cordis preset when Git for Windows is found in a standard installation directory. Other sessions keep their host shell. If Git Bash is installed in a custom location, the adapter may not find it. The adapter changes how the host exposes the bash tool and limits skill-catalog descriptions for those presets. It does not bundle Git and is not a sandbox. DSH permissions and sandbox policy still apply. Other platforms and other presets keep the host configuration.

## Recovery is not a backup of conversations

The recovery tools restore files listed in the generated kit's manifest after verifying their SHA-256 values. Keep the kit private. Extended mode can include local rules, skills and tool paths. Recovery adds missing files and preserves existing registrations. It does not remove extra plugins from an existing target. It does not contain conversation or memory stores and cannot recover deleted conversations. Keep independent backups and review a restore preview before applying it.

Session Commands is the default. Choose either optional plugin explicitly in [setup](SETUP.md#choose-plugins). This preview is for evaluation.
