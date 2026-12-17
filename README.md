# Edit Replay

See what just changed. When a file is changed on disk from outside VS Code, Edit Replay opens it and replays the change as a typing animation.

It was made for AI coding agents such as Claude Code, Codex CLI, Gemini CLI and Aider, which write files directly to disk. It works the same for any other tool that writes to disk.

![Edit Replay replaying changes to three files while Claude Code runs a script](images/demo.gif)

## Features

- **Typing replay**: new code is typed out character by character and highlighted in green.
- **Line-by-line deletion**: code that is removed is first marked in red, then erased one line at a time from the bottom.
- **Stays out of your way**:
  - The replay runs in a read-only tab, and the keyboard focus never moves.
  - Edits that arrive while you are typing wait in a queue and play once you pause.
  - Pressing a key during a replay stops it.
- **Lands on the real file**: when the replay ends, the real file is shown at the same scroll position, and the changed code stays highlighted for a moment.
- **Optional filters**: you can turn on skipping of Git/SVN operations and of bulk changes that touch many files at once.
- **One click to turn off**: click **Edit Replay** in the status bar or press `Ctrl+Alt+R`.

## Usage

1. Install the extension. It starts working right away.
2. Let your AI agent, or any other tool, edit files in the open workspace.
3. Watch the replay. If you are typing, the status bar shows **N queued**. Click it to play immediately.

Commands (Command Palette, `Edit Replay:`):

| Command | What it does |
|---|---|
| Turn On/Off | Turns replay on or off (`Ctrl+Alt+R`). The state is kept per machine. |
| Play Queued Edits Now | Plays waiting edits without waiting for you to pause. |
| Stop Replay and Clear Queue | Stops the current replay and drops waiting edits. |
| Rebuild File Snapshot | Reads the watched files again. |

## Settings

| Setting | Default | Description |
|---|---|---|
| `editReplay.include` | common source, script and config extensions | Glob of the files to watch |
| `editReplay.excludeFolders` | `.git`, `node_modules`, `dist`, `build`, … | Folders with these names are not watched |
| `editReplay.ignoreWorkspaceFolders` | empty | Workspace folders to skip, by the name shown in the Explorer |
| `editReplay.extraFolders` | empty | Folders outside the workspace to watch as well |
| `editReplay.maxFiles` | 20000 | Limit for the startup snapshot |
| `editReplay.maxFileSizeKB` | 1024 | Larger files are not watched |
| `editReplay.idleMs` | 3000 | Pause after your last keystroke before a replay starts |
| `editReplay.charsPerSecond` | 50 | Typing speed |
| `editReplay.deleteLinesPerSecond` | 6 | Deletion speed for multi-line deletes |
| `editReplay.maxDurationMs` | 8000 | Longest replay of one file, typing and deleting together. Large edits are sped up. 0 means no limit |
| `editReplay.openBeside` | true | Replay files that are not on screen in another group, never over the editor you are using. Files already on screen replay in place |
| `editReplay.moveCursor` | false | Move the replay tab's real cursor with the typing, so cursor effect extensions (for example Power Mode) can react. Works when the replay runs in the group you are using, so turn off `openBeside` with it |
| `editReplay.skipSourceControl` | false | Skip changes made by source control operations (Git, SVN, Mercurial, Plastic SCM, Perforce) |
| `editReplay.skipBulkChanges` | 0 (off) | Skip every change when this many files or more change within 2 seconds |
| `editReplay.debounceMs` | 250 | Change notifications for one file within this time are merged |

### Watching folders outside the workspace

By default only the folders of the open workspace are watched. To watch another folder as well, for example shared code that lives next to the project, add it to `extraFolders`:

```json
"editReplay.extraFolders": ["../shared", "D:/libs/common"]
```

- Absolute paths are watched as they are. A leading `~` stands for your home folder.
- Relative paths are resolved against each watched workspace folder, so `../shared` in your user settings only applies to projects that have a `shared` folder next to them. Folders that do not exist are skipped.
- `include`, `excludeFolders`, `maxFiles` and the filters below apply to these folders too.

### Filtering out source control and bulk changes

By default every outside change is replayed, including `git pull` or `svn update`. Two settings can filter those out:

- **`skipSourceControl`**: a change is skipped when it comes from a source control operation such as checkout, pull, update, sync, merge or reset.

  | Source control | Detected from |
  |---|---|
  | Git | `.git/HEAD` or `.git/ORIG_HEAD` changing at the same time |
  | SVN | a new file under `.svn/pristine` at the same time |
  | Mercurial | `.hg/updatestate`, `.hg/merge/` and the rebase, histedit and shelve state files changing at the same time |
  | Plastic SCM / Unity Version Control | `.plastic/plastic.wktree` changing at the same time |
  | Perforce | the changed file being read-only, as files are after `p4 sync`. Not detected when the workspace uses the `allwrite` option. |

  The metadata folder may be inside the workspace folder or in any folder above it. Discarding local changes (`git restore`, `svn revert`, `p4 revert` of a writable file) is still replayed. Detection is best effort, so please report cases it misses.
- **`skipBulkChanges`**: when this many different files or more change within 2 seconds, all of them are skipped. A value of 10 works well. An AI agent usually edits one file every few seconds, while updates, formatters and code generators change many files at once.

While either filter is on, a replay starts about 2 seconds after the change, so that a source control operation or a burst can still be noticed. Skipped files are still read, so their next change replays correctly.

## How it works

- At startup the extension reads the watched files into memory once, as the "before" snapshot. The snapshot is kept compressed, at about a third of the size of the files.
- After that it relies on the operating system's file change notifications. Only the file that changed is compared, and nothing is polled.
- The replay starts after the file has been written, so it appears about half a second after the actual edit.
- The extension never writes to your files and never uses the network.
- In a workspace you have not trusted, workspace values of `extraFolders`, `include`, `maxFiles` and `maxFileSizeKB` are ignored, so a downloaded project cannot make the extension read files outside it.

## Limitations

- **Changes made inside VS Code are not replayed.** This covers your own saves and extensions that edit through the VS Code API. Agents built into the editor, such as Copilot agent mode or Cursor's agent, edit this way and already show their own edits.
- **Files with unsaved edits are skipped.**
- **Snapshot limit**: a file that was not in the startup snapshot, for example beyond `maxFiles`, is replayed from its second change.
- **Encodings**: files that are not UTF-8 are decoded with VS Code's encoding settings (`files.encoding`, `files.autoGuessEncoding`).
- **Remote setups untested**: the extension runs where the workspace is, but Remote SSH, WSL and Dev Containers have not been tested yet.
- **Logs**: details are written to the **Edit Replay** channel of the Output panel.

## 한국어

VS Code 밖에서 디스크의 파일이 바뀌면, 그 파일을 열어 바뀐 부분을 타이핑 애니메이션으로 다시 보여 주는 확장입니다. 파일을 디스크에 직접 쓰는 AI 에이전트(Claude Code, Codex CLI, Gemini CLI, Aider 등)를 위해 만들었고, 다른 도구가 쓴 변경도 똑같이 재생합니다.

- **켜고 끄기**: 상태 표시줄의 **수정 재생** 버튼을 누르거나 `Ctrl+Alt+R`을 누릅니다.
- **재생 방식**: 읽기 전용 재생 탭에서 진행하고, 키보드 포커스는 옮기지 않습니다. 지울 부분은 빨갛게 표시한 뒤 한 줄씩 지우고, 새 코드는 초록색으로 한 글자씩 씁니다.
- **입력 중일 때**: 들어온 수정은 대기열에 쌓였다가 입력을 멈추면 재생합니다. 재생 중에 키를 누르면 바로 멈춥니다.
- **작업 영역 밖 폴더**: 프로젝트 옆의 공용 소스처럼 작업 영역에 없는 폴더도 감시하려면 `editReplay.extraFolders`에 절대 경로나 작업 영역 폴더 기준 상대 경로(예: `../shared`)를 넣습니다.
- **필터**: 기본은 외부 변경을 전부 재생합니다. 소스 컨트롤 업데이트(Git, SVN, Mercurial, Plastic SCM, Perforce)를 거르려면 `editReplay.skipSourceControl`을 켜고, 여러 파일이 한꺼번에 바뀌는 변경을 거르려면 `editReplay.skipBulkChanges`를 10 정도로 둡니다.
- **설정**: 설정 화면에서 `editReplay`를 검색합니다. VS Code가 한국어면 설명도 한국어로 나옵니다.

## License

MIT. Bundled third-party code and its license are listed in `ThirdPartyNotices.txt` inside the extension package.
