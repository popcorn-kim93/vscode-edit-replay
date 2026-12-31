# Changelog

## 0.9.5

- Store each compressed snapshot in a buffer sized to its contents. Small files no longer keep large compression buffers in memory.
- Reuse a previous replay document for the same file when its tab has closed and its contents match the starting text. This reduces the number of documents VS Code keeps in memory during repeated edits.
- See both the compressed data size and allocated snapshot buffer size in the status bar tooltip and the scan log.

## 0.9.1

- Hover over **Edit Replay** in the status bar to see how many files have a snapshot, the file limit, compressed snapshot memory, watched folders and the last scan time.
- Select **Show Watched Files** in the tooltip or run **Edit Replay: Show Watched Files**. Search by name or path and press Enter to open a file. The list updates as files enter and leave the snapshot, even with playback off.
- The count and list follow the same exclusion rules and snapshot limits. The memory figure covers compressed file contents only.

## 0.9.0

- Exclude folders by path relative to each watched root. Add `Source/Generated`, `./Cache` or `Plugins/*/Gen` to `editReplay.excludeFolders`. Plain names still match at every depth, and both slash styles work.
- Skip only the current replay with the new status bar button, the queue or **Edit Replay: Skip Current Replay**. Closing the replay tab now keeps the waiting edits.
- When the same file changes again during playback, you can skip the current replay and remove that file's waiting edit together. New changes to the file still replay. The **×** next to a waiting file removes only that entry.
- **Stop Replay and Clear Queue** still stops everything. Skipping also interrupts the wait for document updates and the final highlight.

## 0.8.22

- Fixed: with `maxQueue` set to 0, a burst of well over 100,000 changed files could stop all replays until the window was reloaded.
- The status bar tooltip lists the first 20 waiting files and how many others there are, so a very long queue no longer slows VS Code down. **Show Replay Queue** still lists them all.
- With `skipBulkChanges` on, telling a bulk change apart stops counting once it reaches the threshold, so tens of thousands of files changing at once, as in a branch switch, no longer freeze the extension for seconds.
- `maxFiles` now also limits files added after startup. When the snapshot is full, the file left unchanged the longest makes room for the one that just changed, so memory no longer grows over a long session. At startup the snapshot is ordered by each file's last modified time.
- When more files match than `maxFiles`, the startup snapshot takes the most recently modified ones across all watched folders, instead of whichever were found first. Workspaces within the limit start exactly as before.

## 0.8.17

- New `excludeFiles` setting: files matching these patterns are not watched. A pattern without `/` matches the file name in any folder, a pattern with `/` the path from the watched folder, for example `src/generated/**`. By default it skips lock files and minified files (`package-lock.json`, `pnpm-lock.yaml`, `*.min.js`, `*.min.css`), which installs and builds rewrite as a whole.
- `excludeFolders` now also skips log and temporary folders (`logs`, `tmp`, `temp`) and the folders Unreal Engine writes on its own (`Intermediate`, `Saved`, `DerivedDataCache`, `Binaries`), such as the config files the editor rewrites in `Saved`. If you set `excludeFolders` yourself, your list is kept as it is.

## 0.8.15

- Catch-up now goes by how far replays have fallen behind, not by how many files are waiting: by default twice as fast once the oldest waiting edit has waited 10 seconds, 4 times at 20 and 6 times at 30, so many edits to a single file speed up too. The stage settings are now `catchUp.stage1Seconds` to `catchUp.stage3Seconds`; the `stageNQueued` settings from 0.8.6 are no longer read.
- Replays no longer stop when the file is changed again from outside while it plays, as when an AI agent edits the same file every few seconds: the replay finishes and the next change follows it. A replay about to start also takes in the changes that arrived since, instead of being skipped. Your own edits to the file still stop the replay.
- In the Settings editor, the custom image lists come right after `effects.particles`.
- New `effects.follow` setting: bursts move with the replay point, where code is being typed or erased, instead of staying where they burst. The finish burst stays where the replay ended.
- New `effects.restart` setting: each new burst replaces the one on screen and starts from the beginning, instead of overlapping it.
- New `effects.offsetX` and `effects.offsetY` settings move every burst by a fixed number of pixels.
- New `effects.randomOffset` setting moves each burst up to that many pixels in a random direction.
- New `effects.randomSize` setting varies each burst's size by up to that percentage.

## 0.8.6

- The status bar shows how many edits are waiting while a replay plays (**Replaying · N queued**), not only between replays. Hover over it to see the file being replayed and the waiting files in order.
- Clicking the queue in the status bar opens it as a list (also **Show Replay Queue** in the Command Palette): play now, pick a file to play next, remove a file, or clear them all.
- Catch-up, on by default: when edits pile up, replays play faster in three stages, 1.5 times as fast with 3 waiting, twice with 6 and 3 times with 10, then return to normal speed. Each stage's count and speed can be changed in `catchUp.*`.
- New `maxQueue` setting: the queue limit, 20 by default as before, can be changed, and 0 removes it. When the oldest edits are skipped, the status bar tooltip says how many.
- Custom particles take a separate image list for typing (`effects.typeImages`), erasing (`effects.eraseImages`) and the finish burst (`effects.finishImages`). Fill in only the ones you want: a situation whose list is empty shows nothing. `effects.customImages` from earlier versions still works for all three while the new lists are empty.
- The README has a guide to making custom images: where each image is drawn, box sizes, display times, and how animation, transparency and the `syntax` color are handled.

## 0.7.17

- `openBeside` is now off by default: a file that is not on screen replays in the editor group you are using, without splitting the editor. Turn it on to keep replays in another group.
- Settings are listed by importance in the Settings editor: where replays open and the replay cursor first, then speed, effects, filters, the watched files, and timing details last.

## 0.7.14

- Replay effects, on by default with `stars` particles, shake and the finish burst. They are drawn at the replay cursor, never in the editor you are typing in, and they stay off while `workbench.reduceMotion` is on.
  - `effects.particles`: bursts while code is typed and erased, in five styles (`sparks`, `pixels`, `stars`, `confetti`, `fire`) or your own images (`custom` with `effects.customImages`; GIFs restart on every burst). Each burst stays where it was drawn. When whole lines are erased, a larger burst spreads over each line, sized to its length.
  - `effects.color`: the style's colors, or `syntax` for the syntax color of the code being typed.
  - `effects.shake`: the replay text shakes a little.
  - `effects.finishBurst`: a larger burst where the change ends. Only while particles are not `off`.
  - Tuning: `effects.size`, `effects.frequency`, `effects.count`, `effects.duration`, `effects.shakeIntensity`. None of them has an upper limit.
- Fix: replays keep the set speed. Before, the time the editor took to show each step was added on top of the set pace, so replays ran slower than set, and more so with effects on. When the editor falls behind, steps are now skipped to stay on time.
- The log shows how long each replay took against the planned time.
- The replay tab scrolls sideways too, so the cursor stays in view while a long line is typed or erased.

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
