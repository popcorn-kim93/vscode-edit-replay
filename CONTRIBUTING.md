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

## Maintainer workflow

The optional Windows scripts run from a Perforce project folder. Contributors using Git directly can use the build instructions above. Maintainers need Node 22+, Git, an authenticated GitHub CLI with push and workflow access, and a synced P4 client. The scripts keep a separate, clean Git clone under `%LOCALAPPDATA%\EditReplay\github`. Leave that clone on main. Every file in this project's submitted snapshot is intended for publication.

1. Open only project files in one numbered P4 changelist. Review additions and deletions. With no pending work, omit `-Change` to mirror submitted changes.
2. Use `.\scripts\sync.ps1 -Change 1234 -Message "Explain the change" -DryRun` to validate the candidate in a temporary folder. Omit `-DryRun` to submit that CL and push main without publishing.
3. To release, put notes under `## Unreleased` at the top of CHANGELOG.md. Run `.\scripts\release.ps1 -Change 1234 -Bump minor` in place of sync. Choose patch (default), minor, major or `-Version x.y.z`. Use `-DryRun` to preview the new version without submitting or pushing.
4. The script checks the Git history against P4, tests and packages the candidate, then submits it. It exports the submitted revision again and compares its Git tree with the tested tree before pushing main and the version tag atomically. A release with only submitted edits creates a dedicated version CL if needed.
5. Publish builds a single VSIX, checks both registries, and attaches that file and its checksum to the GitHub release. Marketplace uses OIDC. Open VSX uses trusted publishing or the configured OVSX_PAT secret. The manual **Editor checks** workflow exercises the package in isolated Cursor and code-server hosts.

If submission succeeded but the push failed, retry without `-Change` using the same explicit `-Version`. Once the tag exists, use **Re-run failed jobs** on its Publish run. Never move a published tag. If the dedicated clone or the remote diverges, reconcile those edits before retrying.
