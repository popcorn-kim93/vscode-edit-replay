# Contributing

Bug reports and pull requests are welcome.

## Building from source

Requirements: Node.js 22 or later.

```
npm ci
npm test            # unit tests for the diff and frame logic
npm run typecheck
npm run package     # builds dist/extension.js and the .vsix
```

To try your changes, open this folder in VS Code and press `F5`. A new VS Code window starts with the extension loaded from source.

To run the desktop host test in an isolated workspace after building, use PowerShell:

```powershell
$root = node test/prepare-host.cjs
code --user-data-dir="$root/user" --extensions-dir="$root/extensions" --disable-extensions --disable-workspace-trust --extensionDevelopmentPath="$PWD" --extensionTestsPath="$PWD/test/host.cjs" "$root/project"
```

The test writes only to its generated fixture. It checks real watcher events, relative exclusions, same-file edits during playback, tab close and queue preservation.

Install a built package with:

```
code --install-extension vscode-edit-replay-<version>.vsix
```

## Layout

| Path | Contents |
|---|---|
| `src/extension.ts` | File watching, snapshot, queue and replay in the editor |
| `src/frames.ts` | Builds the animation frames for one edit |
| `src/diffSegments.ts` | Turns a before/after pair into insert and delete segments |
| `src/text.ts` | Decoding of file contents |
| `src/filters.ts` | Source control and bulk change filters |
| `l10n/`, `package.nls*.json` | Translations (English is the default, Korean is included) |
| `test/` | Unit tests |

User-facing strings go through `vscode.l10n.t()` in code and `%key%` entries in `package.json`. Add the Korean text to `l10n/bundle.l10n.ko.json` or `package.nls.ko.json` when you add a string.
