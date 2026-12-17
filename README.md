# Edit Replay

See what just changed. When a file is changed on disk from outside VS Code, Edit Replay opens it and replays the change as a typing animation.

It was made for AI coding agents such as Claude Code, Codex CLI, Gemini CLI and Aider, which write files directly to disk. It works the same for any other tool that writes to disk.

![Edit Replay replaying changes to three files while Claude Code runs a script](images/demo.gif)

## Why this exists

Be honest: nobody writes code by hand anymore, right? My setup is code on the left and an AI agent on the right, and the left half of my screen is basically dead. The agent is busy rewriting half the project while my editor just sits there in silence. So I made the editor look busy too. I chat with the AI, and to anyone walking by, it looks like I am coding furiously.

How it works: when a file changes outside the editor, Edit Replay notices and replays the change as typing. The plan was to show only the AI's edits, but any change to a watched folder gets replayed, source control updates included. Not quite what I intended, but I kind of like it, so it stays. If you don't, `skipSourceControl` filters those out.

About that filter: I have only tested it with SVN. It is built for Git, Mercurial, Plastic SCM and Perforce too, but if it misbehaves with yours, [open an issue](https://github.com/popcorn-kim93/vscode-edit-replay/issues) and I will fix it.

Anyway, thanks, and have fun with it!

## Features

- **Typing replay**: new code is typed out character by character and highlighted in green.
- **Line-by-line deletion**: code that is removed is first marked in red, then erased one line at a time from the bottom.
- **Stays out of your way**:
  - The replay runs in a read-only tab, and the keyboard focus never moves.
  - Edits that arrive while you are typing wait in a queue and play once you pause.
  - Pressing a key during a replay stops it.
- **Lands on the real file**: when the replay ends, the real file is shown at the same scroll position, and the changed code stays highlighted for a moment.
- **Effects**: particles that burst from the replay cursor, a light shake while code is typed, and a burst when a replay finishes. On by default with `stars` particles.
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
| `editReplay.effects.particles` | stars | Particles from the replay cursor: `off`, `sparks`, `pixels`, `stars`, `confetti`, `fire` or `custom` |
| `editReplay.effects.shake` | true | Shake the text of the replay tab a little while it is typed and erased |
| `editReplay.effects.finishBurst` | true | A larger burst where the change ends when a replay finishes. Only while particles are not `off` |
| `editReplay.effects.*` | | Color, custom images, size, frequency, count, duration and shake intensity: see [Effects](#effects) |
| `editReplay.moveCursor` | false | Move the replay tab's real cursor with the typing, so cursor effect extensions (for example Power Mode) can react. Works when the replay runs in the group you are using, so turn off `openBeside` with it |
| `editReplay.skipSourceControl` | false | Skip changes made by source control operations (Git, SVN, Mercurial, Plastic SCM, Perforce) |
| `editReplay.skipBulkChanges` | 0 (off) | Skip every change when this many files or more change within 2 seconds |
| `editReplay.debounceMs` | 250 | Change notifications for one file within this time are merged |

### Effects

Particles are here! Effects you may have seen somewhere before (yes, Power Mode, we see you) now play in the replay too.

![Star particles, a light shake, a burst over each erased line and a finish burst during a replay](images/effects.gif)

Effects are drawn at the replay cursor, in the replay tab, never in the editor you are typing in. Each burst stays where it was drawn while the cursor moves on, and when whole lines are erased, a larger burst spreads over each line. Particles (`stars`), shake and the finish burst are on by default. Setting `effects.particles` to `off` turns off the finish burst too, and every effect stays off while `workbench.reduceMotion` is `on`.

```jsonc
"editReplay.effects.particles": "sparks",   // sparks, pixels, stars, confetti, fire or custom
"editReplay.effects.color": "syntax",       // preset colors, or the syntax color of the code being typed
"editReplay.effects.shake": true,
"editReplay.effects.finishBurst": true
```

| Setting | Default | Description |
|---|---|---|
| `effects.color` | preset | `preset`: green while typing, red while erasing. `syntax`: the syntax color of the code under the replay cursor |
| `effects.customImages` | [] | Images for `custom`: GIF, PNG, APNG, WebP, SVG or JPEG up to 1 MB each, as absolute, `~/` or workspace-relative paths, https URLs or data URIs. One is picked at random per burst, and GIFs restart each time |
| `effects.size` | 1 | Size as a multiple of the default |
| `effects.frequency` | 14 | Most bursts per second |
| `effects.count` | 9 | Particles per burst. The finish burst has five times as many |
| `effects.duration` | 700 | Milliseconds one burst stays where it was drawn. The finish burst lasts twice as long |
| `effects.shakeIntensity` | 2 | Shake distance in pixels |

Custom images are read once and sent with every burst, so small images (tens of KB) keep replays smooth. None of the numbers has an upper limit, but large counts, rates and durations keep many particles on screen at once and can slow the editor down. In untrusted workspaces, the effect images and numbers from the workspace settings are ignored.

Cursor effect extensions such as Power Mode react to every document change and draw at your own cursor, so during a replay they fire where you are, not where the code is typed. Use these settings instead, or pause that extension while you watch replays.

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
- **Source control filter tested with SVN only**: Git, Mercurial, Plastic SCM and Perforce are supported but not yet tested.
- **Remote setups untested**: the extension runs where the workspace is, but Remote SSH, WSL and Dev Containers have not been tested yet.
- **Logs**: details are written to the **Edit Replay** channel of the Output panel.

## 한국어

여러분, 아직도 손으로 직접 코딩하는 분은 없겠죠? 이 대 AI 시대에 코드는 더 이상 사람이 치지 않습니다. 저는 왼쪽에 코드, 오른쪽에 AI 에이전트를 펼쳐 두고 일하는데, 왼쪽 화면은 거의 죽은 거나 다름없습니다. AI는 열심히 코드를 고치고 있는데 제 왼쪽 창은 너무 조용해요! 저는 AI랑 대화만 하는데 옆에서 보면 열심히 코딩하는 것처럼 보이면 재밌겠다 싶어서 만들어 봤습니다.

원리는 간단합니다. 편집기 안이 아니라 밖에서 파일이 바뀌면 이를 감지해서, 바뀐 부분을 타이핑 애니메이션으로 재생합니다. 원래는 AI가 고칠 때만 보이게 하려 했는데, 소스 컨트롤 업데이트처럼 감시 중인 폴더의 파일이 바뀌면 그것도 같이 재생됩니다. 의도와는 조금 다르지만... 저는 나쁘지 않아서 그대로 기능으로 남겼습니다.

그래도 소스 컨트롤로 바뀐 건 거를 수 있게 `editReplay.skipSourceControl` 필터를 만들어 뒀습니다. 다만 SVN에서만 테스트해 봐서 다른 소스 컨트롤에서도 정확히 동작하는지는 모르겠습니다. 쓰시다가 이상하면 [이슈](https://github.com/popcorn-kim93/vscode-edit-replay/issues)로 알려 주세요. 수요가 있으면 그쪽 버그도 더 고쳐 보겠습니다.

여튼 감사합니다, 재밌게 써 주세요!

VS Code 밖에서 디스크의 파일이 바뀌면, 그 파일을 열어 바뀐 부분을 타이핑 애니메이션으로 다시 보여 주는 확장입니다. 파일을 디스크에 직접 쓰는 AI 에이전트(Claude Code, Codex CLI, Gemini CLI, Aider 등)를 위해 만들었고, 다른 도구가 쓴 변경도 똑같이 재생합니다.

- **켜고 끄기**: 상태 표시줄의 **수정 재생** 버튼을 누르거나 `Ctrl+Alt+R`을 누릅니다.
- **재생 방식**: 읽기 전용 재생 탭에서 진행하고, 키보드 포커스는 옮기지 않습니다. 지울 부분은 빨갛게 표시한 뒤 한 줄씩 지우고, 새 코드는 초록색으로 한 글자씩 씁니다.
- **입력 중일 때**: 들어온 수정은 대기열에 쌓였다가 입력을 멈추면 재생합니다. 재생 중에 키를 누르면 바로 멈춥니다.
- **작업 영역 밖 폴더**: 프로젝트 옆의 공용 소스처럼 작업 영역에 없는 폴더도 감시하려면 `editReplay.extraFolders`에 절대 경로나 작업 영역 폴더 기준 상대 경로(예: `../shared`)를 넣습니다.
- **필터**: 기본은 외부 변경을 전부 재생합니다. 소스 컨트롤 업데이트(Git, SVN, Mercurial, Plastic SCM, Perforce)를 거르려면 `editReplay.skipSourceControl`을 켜고, 여러 파일이 한꺼번에 바뀌는 변경을 거르려면 `editReplay.skipBulkChanges`를 10 정도로 둡니다.
- **이펙트**: 파티클 추가! 어디서 본 듯한(Power Mode) 이펙트도 넣었습니다. `editReplay.effects.particles`(sparks, pixels, stars, confetti, fire, custom), `editReplay.effects.shake`, `editReplay.effects.finishBurst`로 재생 커서의 파티클, 흔들림, 마무리 폭죽을 켤 수 있습니다. 파티클은 터진 자리에 남고, 줄이 통째로 지워지면 그 줄 위에서 줄 길이만큼 크게 터집니다. `effects.color`를 `syntax`로 두면 타이핑 중인 코드의 구문 색으로 나오고, `custom`은 `effects.customImages`에 넣은 내 이미지(GIF 등)를 씁니다. 크기·빈도·입자 수·지속 시간·흔들림 폭도 조절할 수 있습니다. 기본값은 stars 파티클·흔들림·마무리 폭죽이 켜져 있고, 파티클을 off로 두면 마무리 폭죽도 같이 꺼집니다. 내가 입력 중인 에디터에는 그리지 않습니다.
- **설정**: 설정 화면에서 `editReplay`를 검색합니다. VS Code가 한국어면 설명도 한국어로 나옵니다.

## License

MIT. Bundled third-party code and its license are listed in `ThirdPartyNotices.txt` inside the extension package.
