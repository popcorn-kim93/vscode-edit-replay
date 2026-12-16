# Changelog

## 0.6.0

- New `extraFolders` setting: watches folders outside the workspace too. Give absolute paths, or paths relative to each workspace folder such as `../shared`.
- Fix: replays no longer cover the editor you are using. A file that is not on screen replays in another editor group, and later replays stay in that same group instead of jumping between groups when several files change at once. A file that is already on screen replays where it is shown.
- Closing the replay tab during a replay now stops it and clears the queue. Before, the replay went on unseen and then opened the file anyway.
- `moveCursor` is now off by default. It only has an effect when the replay runs in the editor group you are using, which `openBeside` (on by default) avoids.
- `maxDurationMs` can be 0 for no limit: every edit then plays at the set speeds, however long it takes.
- Untrusted workspaces: the workspace values of `extraFolders`, `include`, `maxFiles` and `maxFileSizeKB` are ignored until you trust the workspace.
- Uses less memory: the file snapshot is kept compressed, at about a third of its former size.
- Source control metadata is watched only while `skipSourceControl` is on.
- Fix: the record of files you saved yourself grew without limit.
- Fix: on case-sensitive file systems (Linux, some macOS volumes), files whose names differ only in case shared one snapshot.
- Fix: when the path of a watched folder itself contained a name from `excludeFolders` (for example `C:\build\app`), every change in it was ignored. Only the folders below the watched folder are matched now.

## 0.5.0

This version did not reach the Marketplace. Its changes ship in 0.6.0.

- New `skipSourceControl` setting: skips changes made by source control operations. Git, SVN, Mercurial and Plastic SCM are detected from their metadata, Perforce from read-only files after a sync.
- New `skipBulkChanges` setting: skips every change when many files change within 2 seconds, for example updates, formatters or code generators.
- Both are off by default.

## 0.4.0

- First public release, as **Edit Replay - Typing Animation** (`GamnaBit.vscode-edit-replay`). Settings and commands now use the `editReplay` prefix.
- English and Korean UI.
- Watches all workspace folders by default. Use `ignoreWorkspaceFolders` to skip large folders.
- General-purpose defaults for `include` and `excludeFolders`.
- New `maxFiles` limit for the startup snapshot.
- Files that are not UTF-8 are decoded with VS Code's encoding settings (`files.encoding`, `files.autoGuessEncoding`).

## 0.3.0

- New `moveCursor` setting: the real cursor of the replay tab follows the typing, so cursor effect extensions such as Power Mode can react to the replay.

## 0.2.0

- Replays in a read-only replay tab, then swaps to the real file at the same scroll position.
- Deleted lines are highlighted, then erased one line at a time.
- Slower default typing speed.

## 0.1.0

- Initial version.
