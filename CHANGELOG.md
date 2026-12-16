# Changelog

## Workflow Kit 0.2.1-preview.5

Tested with the Windows runtime of DeepSeek Harness Desktop 0.3.0-rc.3.

- **Plan Mode is enforced across plugins.** Session Memory, checkpoints and restore, verification guidance, team-role guards and temporary screenshot cleanup now resolve the preset-scoped Plan Mode service. Active or pending Plan Mode keeps memory read-only and blocks restore and other write-side behavior.
- **Verification stays inside its target.** Path arguments for `pytest` and `node --test` now limit test evidence to those targets, so a passing run in another module cannot certify an edited module. A Node summary that explicitly reports `cancelled 0` can count as a passing result. These checks remain advisory.
- **Routing and Design Control keep intent.** Romanian, English and Simplified Chinese stop/negation requests no longer load a skill for work they forbid. A selected `/design` direction still reaches the model for analysis-only or no-write requests without granting write access.
- **Lower skill context cost.** Short progress-only questions skip automatic routing, duplicate visible skill renderings are shortened, and preset skill catalog summaries default to 96 characters. Model calls, the catalog and conversation history still consume tokens.
- **Session Commands 2.3.0** binds a panel selection to its checkpoint, row and operation. Both action surfaces reject stale replies, identify deletions and explain omissions. Multiple updates to one file inside a native patch retain the original snapshot.
- **Session Memory 2.3.0** refreshes active plugin context after project changes and edits across sessions. Updates and deletion check the last read or saved revision under the write lock. Auto Memory rejects conflicting notes, omits automatic body excerpts and rebuilds a damaged or missing index from valid topics.
- **Session Delete 1.1.2** rechecks confirmation expiry after waiting for JSONL writer locks. An expired request stops before deleting history.
- **Routing and verification** recognize additional English and Simplified Chinese requests, test plans, explicit zero-test results and common module selectors. These checks are advisory.
- **Setup and recovery** use a new version directory, recognize both Preview 4 copies, preserve the activation selection in format 2 kits and require explicit opt-in for optional plugins in older kits. The Windows launcher adds backup and version inspection.

### Upgrade

Close DSH. Keep your previous installer and plugin folders. Extract the complete ZIP into a new directory. Run **Start.cmd**, select the installed plugins to upgrade and inspect the preview before typing **YES**. Terminal users can run `node setup.cjs` with the appropriate optional flags and repeat with `--apply`. Keep the printed backup name for [rollback](docs/SETUP.md#roll-back-a-specific-operation). Existing direct links remain managed separately.

### Earlier previews

Preview 4 added Windows shell integration and recovery tools. Preview 3 introduced Auto Memory and Workflow actions. Preview 2 offered optional plugins. Preview 1 introduced selective undo.
