# DeepSeek Harness recovery kit

Use a trusted private kit to restore missing Workflow Kit components. Preview 5 targets DSH Desktop 0.3.0-rc.3 on Windows. The source profile determines the activation list. Archived bundles can include inactive manual copies. Keep the entire folder private.

The kit excludes conversation and memory stores, accounts, provider settings, user profiles, screenshots, installed dependencies and project data. The generator includes the declared plugin files and its recovery helpers. Extended mode can include local instructions, skills and MCP dependency files. These can contain private information. Review the kit before archiving it.

## Preview

Use Node.js 24 and open a terminal in the kit directory. After reinstalling DSH, open the desired desktop profile once, save your work and exit DSH completely. Check compatibility after a DSH update.

```powershell
node restore.cjs
```

By default the target is the current user's home directory and the profile is `desktop`. The command checks each listed SHA-256 digest in `manifest.json`, validates the package contents and compares files and plugin links. A checksum detects accidental damage. Run only a trusted copy of the script and manifest, as the manifest is unsigned. Keep an independent hash of the manifest with your backups.

- `missing` means a file or link can be created if its bundle has no conflicts.
- `same` means the file content or link target matches.
- `different` leaves the existing file alone. A difference in a plugin blocks the entire plugin. An MCP dependency file mismatch blocks both dependency files.
- `review` leaves that plugin's files, links and declarations alone. Compare them manually with the copy under `payload/dsh/plugins`.

A successful preview can still report unresolved differences. A missing or incompatible profile prevents automatic registration. Create a valid profile before applying the kit if you want the plugins registered immediately.

## Apply and verify

```powershell
node restore.cjs --apply
node restore.cjs
```

The script restores missing files beneath `.dsh` and `.agents/skills`. It adds missing bundle and dependency entries only for selected plugins and uses relative dependency paths. Existing official bundles and other profile fields are retained. The script creates directory junctions on Windows and symbolic links on other platforms. It never writes the active Cordis overlay. The restore script reads the selected bundle names from `profile-local.json` and rebuilds relative links for the target.

Before replacing the profile's `package.json`, the script saves its exact original bytes to `package.json.before-dsh-<id>` beside the profile file. Keep that backup private. While DSH is closed, compare it with the current profile before restoring it manually. Preserve any subsequent edits. Remove only links you have verified belong to this restore. Keep the recovered files if any other profile uses them. File recovery is additive and is not one atomic transaction. A failed operation may have created files or links. Inspect the error and preview again before retrying.

## Other homes, named profiles and older kits

Use an existing absolute user directory containing or intended to contain `.dsh`. Supply the profile folder name rather than a path. Test in an isolated folder before applying to another account. Review local Windows paths and shell requirements before opening that copy of DSH.

```powershell
$testHome = Join-Path $env:TEMP ('DSH sample ' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $testHome
node restore.cjs --home "$testHome" --profile "Lab 1"
node restore.cjs --home "$testHome" --profile "Lab 1" --apply
```

An empty home receives files only. Create the named profile in DSH and repeat the restore to register its links. Existing profile directories are expected under `.dsh/profiles/<name>`. If no profile name is supplied, the script uses `desktop`.

Format 2 stores the activation list in the checksummed `profile-local.json`. Preview distinguishes archived packages from selected registrations. Restore keeps existing target registrations and never removes extras. Use a fresh initialized profile for the exact selection. A format 1 kit has no reliable activation list. Use the Preview 5 restore script with `--kit` and explicitly add `--with-memory` or `--with-delete` for desired optional bundles in that kit. Without flags only archived Session Commands is selected. Never use an older restore script for these safeguards.

```powershell
node restore.cjs --kit "D:\Backups\Earlier DSH kit" --home "$testHome"
```

## Optional integrations and checks

If MCP dependency manifests are present, review them first. Run `npm ci --ignore-scripts` in the restored `.dsh/mcp` directory only when you intend to rebuild its dependencies using the npm registry. The command replaces that directory's installed dependencies. Edit the existing MCP entries individually. For a stdio entry, set `toolLoading: on-demand` inside its existing `config` and keep all other fields. Use `mcp.cordis.yml` only as a manual template for missing entries. Replace `<DSH_HOME>` with the absolute path of the target `.dsh` directory using forward slashes and verify the Node executable. Older templates may contain paths from the original machine.

The Windows Git Bash adapter uses Git for Windows and finds it in standard installation locations. The integrated browser check requires Playwright MCP. If changing machines, inspect machine-specific paths in local rules and optional configuration. The portable repository does not include a test suite or captured test data.

After reviewing the preview and applying the restore, restart DSH and test the plugins in a new disposable workspace. A clean file comparison alone does not demonstrate host or model behavior.

## Make another private copy

Run the following in the complete extracted distribution or a restored DSH home. Close DSH first. The default profile is `~/.dsh/profiles/desktop`. Put `--profile "<absolute-profile-directory>"` before the destination to select another initialized local profile. Standard setup copies and manual `link:` dependencies with matching junctions or symlinks are supported. Other package layouts must be reviewed separately. Choose a new directory under an existing parent.

```powershell
$destination = Join-Path ([Environment]::GetFolderPath('Desktop')) ('DSH-Recovery-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
node tools/make-recovery.cjs "$destination"
Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $destination 'manifest.json')
node (Join-Path $destination 'restore.cjs')
```

To include eligible local rules, skills and MCP files from the conventional `.dsh/profiles/<name>` layout, add `--extended` before the destination. Never upload a recovery kit. Profile rollback and plugin recovery do not restore project files or conversations.
