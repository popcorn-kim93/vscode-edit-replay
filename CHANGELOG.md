# Changelog

## 0.5.0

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
