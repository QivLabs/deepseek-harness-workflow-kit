# Install, remove or recover

[Quick start](../README.md) · [Limits](LIMITS.md) · [Developer reference](MANUAL.md)

Use a local, initialized Desktop profile that you own. Close DSH and other installers first. Review the source. Keep a backup of important work and the package used for installation. Never run this as administrator. Do not mix the automatic setup with a manual DSH plugin link for the same bundle.

## Default profile

The launcher uses the Electron runtime in the standard Windows DSH Desktop installation or falls back to Node.js in Program Files. If the launcher is unavailable, use Node.js 24 and run the following commands at the root of the extracted folder.

```sh
node setup.cjs
node setup.cjs --apply
```

The first command is read-only. The second installs Session Commands. No dependency download or account sign-in is performed. To choose another profile, put `--profile` first. Replace the example with the absolute folder containing your initialized profile's `package.json`.

```sh
node setup.cjs --profile "C:/example/desktop"
node setup.cjs --profile "C:/example/desktop" --apply
```

Setup checks `dsh.profile.bundles` and existing links, copies the selected plugins to `.workflow-kit-preview-5` inside the profile, then links each copy under `node_modules/@local`. On Windows this uses junctions. Other platforms use directory symlinks. Desktop integration outside Windows is unverified. Repeating installation with identical files leaves an existing valid installation in place.

Session Commands includes the Windows Git Bash adapter. It needs Git for Windows installed separately in a standard location; without it the host shell configuration is kept. The installer does not run Git or PowerShell. After restarting DSH, use `/checkpoint status` in a fresh session to confirm the bundle loads.

## Choose plugins

| Start.cmd | Terminal preview | What gets installed or updated |
| --- | --- | --- |
| I | `node setup.cjs` | Session Commands |
| M | `node setup.cjs --with-memory` | Commands and Memory |
| D | `node setup.cjs --with-delete` | Commands and Delete |
| A | `node setup.cjs --with-memory --with-delete` | All three |

Review the preview and type **YES** in the launcher or repeat your terminal command with `--apply`. Unselected plugins keep their current state. Memory stores notes in plain text and starts enabled in new conversations. Delete replaces the workspace removal entry with a permanent deletion action. Back up important conversations before enabling it.

## Upgrade from Preview 1 through Preview 4

Close DSH. Keep the old installation and extract the new archive into a separate folder. Select **I** in the new launcher or run the default commands above. Include **M**, **D** or **A** to upgrade the optional plugins too; any optional plugin you leave out stays linked to its previous copied version until you select it in a later run.

For a setup installation from Preview 1 through Preview 4, the preview shows **Upgrade**. Setup recognizes the previous linked copies, keeps the `.workflow-kit-preview-1`, `.workflow-kit-preview-2`, `.workflow-kit-preview-3` or `.workflow-kit-preview-4` folder intact and switches the selected plugins to the new copy. The installer checks known file sets and SHA-256 fingerprints for each selected older plugin, including both Preview 4 Commands builds. An unexpected local edit blocks migration. Save the backup name from this operation. Rollback with the Preview 5 installer restores the previous links and exact manifest. A recreated link has a new identity, so older backups may no longer apply.

Manual checkout links and installations from DSH's plugin manager are managed separately. Update those through the original installation method.

## Remove

```sh
node setup.cjs --remove
node setup.cjs --remove --apply
```

These commands preview and unlink all plugins installed by Preview 5. Add `--with-memory` or `--with-delete` to both commands to remove only that plugin. In the launcher, **U** removes all, **RM** removes Memory and **RD** removes Delete. Plugins left linked to an earlier Preview 1–4 copy must be selected for upgrade before Preview 5 setup can remove them, or removed with the matching old installer. Backups and copies are retained. Notes and DSH history stay on disk. Use the same profile selector on all commands. Restart DSH after applying a change.

## Roll back a specific operation

Keep the backup name printed by setup. It begins with `.dsh-profile-backup-`. Replace the placeholder below with that exact name. Rollback takes effect immediately.

```sh
node setup.cjs --rollback "<backup-name>"
```

Rollback checks the current manifest and link identities. It can refuse if the profile was edited, a link changed, or another operation intervened. Backups include private profile settings. Never post their contents. Profile rollback does not undo work in a project.

## Diagnostics and backup

**V** shows the kit version, DSH version when launched through DSH Electron, active plugin versions and link types. With Node.js, run `node setup.cjs --diagnose` and check DSH About for the host version. **B** creates a private recovery directory. To use a custom profile, run `node tools/make-recovery.cjs --profile "C:/example/desktop" "D:/Backups/Kit5"` with your own paths. [Restore a backup](../tools/recovery-guide.md).

## When setup stops

- **No initialized profile** - Launch DSH once and close it. Check the profile path.
- **Existing bundle** - Keep the current installation. Manage a UI-installed bundle through DSH. Manage a checkout link with the [original installer](MANUAL.md#alternative-profile-installer).
- **Installed files differ** - Keep the existing copy and check it against the matching archive. Setup refuses to overwrite a modified copy.
- **Interrupted installation** - A failed attempt can leave a private backup, lock or copied files. Close all installers, preserve the current files and compare the profile with its backup before retrying.
- **No command after restart** - Confirm DSH version and profile, then check Plugins. The current target is 0.3.0-rc.3.
