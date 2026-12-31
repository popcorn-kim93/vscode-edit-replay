# Edit Replay

[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=GamnaBit.vscode-edit-replay) · [Open VSX](https://open-vsx.org/extension/GamnaBit/vscode-edit-replay) · [Download VSIX](https://github.com/popcorn-kim93/vscode-edit-replay/releases/latest)

Nobody here still writes code by hand, right? In this great age of AI, people no longer type code. I work with code on the left and an AI agent on the right, and my left screen is as good as dead. The AI is busy fixing code while my left window stays way too quiet! I only chat with the AI, but I thought it would be fun if, to anyone looking over, it seemed like I was hard at work coding. So I made this.

The idea is simple. When a file changes outside the editor rather than inside it, Edit Replay notices and replays the change as a typing animation. I meant it to show only the AI's edits, but when files in a watched folder change some other way, such as a source control update, those replay too. Not quite what I intended... but I don't mind it, so I kept it as a feature.

Still, I added the `editReplay.skipSourceControl` filter so you can skip changes made by source control. I have only tested it with SVN, though, so I can't say for sure that it works right with other source control tools. If something looks off, let me know in an [issue](https://github.com/popcorn-kim93/vscode-edit-replay/issues). If there is demand, I will fix more bugs on that side.

Anyway, thanks, and have fun with it!

![Edit Replay replaying changes to three files while Claude Code runs a script](images/demo.gif)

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
3. Watch the replay. If you are typing, the status bar shows **N queued**. Click it to open the queue, where you can play now, pick a file to play next, remove one or clear them all. While a replay plays, it shows **Replaying · N queued**; hover over it to see the waiting files in order. When replays fall behind, they speed up to catch up.

Use the step-over button on the status bar to skip just the current replay. Closing the replay tab does the same. Open the queue to skip the playing file, remove a waiting edit with **×**, or move one to the front by selecting it. If another edit to the playing file is already waiting, you can also skip both together. Future edits still replay.

### Check which files are watched

Hover over **Edit Replay** in the status bar to see the current file count and limit, watched folder count, last scan time and two snapshot sizes. **Compressed snapshot data** measures the compressed file contents. **Allocated snapshot buffers** measures the storage held by the buffers that contain those bytes. Each snapshot uses a buffer sized to its contents, so the values normally match. Neither includes file paths, the replay queue, editor memory or temporary compression buffers.

Select **Show Watched Files** in the tooltip or run **Edit Replay: Show Watched Files** from the Command Palette. Search for a name like `Camera.cpp` or a path like `Source/Camera.cpp` and press Enter to open it. The list follows the snapshot as files enter or leave it, even when playback is off.

The count and list cover files with a snapshot currently in memory. Excluded files, binary files, files over the size limit and files evicted by `maxFiles` do not appear. Opening the list does not rescan the disk.

### Commands

| Command | What it does |
|---|---|
| Turn On/Off | Turns replay on or off (`Ctrl+Alt+R`). The state is kept per machine. |
| Play Queued Edits Now | Plays waiting edits without waiting for you to pause. |
| Skip Current Replay | Moves on to the next edit, keeping every waiting edit. |
| Skip Current Replay and Remove Queued Edits for This File | Also removes pending replays of this file. Other files keep their order. |
| Stop Replay and Clear Queue | Stops the current replay and drops waiting edits. |
| Show Replay Queue | Lists the waiting edits: pick one to play next, remove one, or clear them. Clicking the queue in the status bar opens it too. |
| Show Watched Files | Searches the current snapshot by name or path. Press Enter to open the selected file. |
| Rebuild File Snapshot | Reads the watched files again. |

## Settings

| Setting | Default | Description |
|---|---|---|
| `editReplay.openBeside` | false | Replay files that are not on screen in another group, never over the editor you are using. Off: they replay in the group you are using. Files already on screen replay in place |
| `editReplay.moveCursor` | false | Move the replay tab's real cursor with the typing, so cursor effect extensions (for example Power Mode) can react. Works when the replay runs in the group you are using, so leave `openBeside` off with it |
| `editReplay.charsPerSecond` | 50 | Typing speed |
| `editReplay.deleteLinesPerSecond` | 6 | Deletion speed for multi-line deletes |
| `editReplay.maxDurationMs` | 8000 | Longest replay of one file, typing and deleting together. Large edits are sped up. 0 means no limit |
| `editReplay.idleMs` | 3000 | Pause after your last keystroke before a replay starts |
| `editReplay.catchUp.enabled` | true | When replays fall behind, play faster to catch up, in three stages |
| `editReplay.catchUp.stage1Seconds` … `stage3Speed` | 10 s → 2, 20 s → 4, 30 s → 6 | Each stage: once the oldest waiting edit has waited this many seconds, play this many times as fast. 0 seconds turns a stage off |
| `editReplay.effects.particles` | stars | Particles from the replay cursor: `off`, `sparks`, `pixels`, `stars`, `confetti`, `fire` or `custom` |
| `editReplay.effects.shake` | true | Shake the text of the replay tab a little while it is typed and erased |
| `editReplay.effects.finishBurst` | true | A larger burst where the change ends when a replay finishes. Only while particles are not `off` |
| `editReplay.effects.*` | | Color, custom images, size, frequency, count, duration and shake intensity: see [Effects](#effects) |
| `editReplay.skipSourceControl` | false | Skip changes made by source control operations (Git, SVN, Mercurial, Plastic SCM, Perforce) |
| `editReplay.skipBulkChanges` | 0 (off) | Skip every change when this many files or more change within 2 seconds |
| `editReplay.maxQueue` | 20 | Most edits that can wait in the queue. Beyond it the oldest are skipped. 0 means no limit |
| `editReplay.include` | common source, script and config extensions | Glob of the files to watch |
| `editReplay.excludeFolders` | `.git`, `node_modules`, `dist`, `build`, `logs`, `tmp`, Unreal's `Intermediate` and `Saved`, … | Folder names or [paths relative to each watched root](#excluding-folders) |
| `editReplay.excludeFiles` | `package-lock.json`, `pnpm-lock.yaml`, `*.min.js`, `*.min.css` | Files matching these patterns are not watched. A pattern without `/` matches the file name in any folder, a pattern with `/` the path from the watched folder (`src/generated/**`) |
| `editReplay.extraFolders` | empty | Folders outside the workspace to watch as well |
| `editReplay.ignoreWorkspaceFolders` | empty | Workspace folders to skip, by the name shown in the Explorer |
| `editReplay.maxFiles` | 20000 | Most files kept in the snapshot. When it is full, the file unchanged the longest makes room for the one that just changed |
| `editReplay.maxFileSizeKB` | 1024 | Larger files are not watched |
| `editReplay.debounceMs` | 250 | Change notifications for one file within this time are merged |

### Effects

Particles added! I also put in effects you may have seen somewhere (Power Mode).

![Star particles, a light shake, a burst over each erased line and a finish burst during a replay](images/effects.gif)

Effects are drawn at the replay cursor, in the replay tab, never in the editor you are typing in. Each burst stays where it was drawn while the cursor moves on, and when whole lines are erased, a larger burst spreads over each line. Turn on `effects.follow` to have bursts move with the replay point instead, and `effects.restart` to show one burst at a time, each new one starting over. Particles (`stars`), shake and the finish burst are on by default. Setting `effects.particles` to `off` turns off the finish burst too, and every effect stays off while `workbench.reduceMotion` is `on`.

```jsonc
"editReplay.effects.particles": "sparks",   // sparks, pixels, stars, confetti, fire or custom
"editReplay.effects.color": "syntax",       // preset colors, or the syntax color of the code being typed
"editReplay.effects.shake": true,
"editReplay.effects.finishBurst": true
```

| Setting | Default | Description |
|---|---|---|
| `effects.typeImages` | [] | Images for `custom` while code is typed: GIF, PNG, APNG, WebP, SVG or JPEG up to 1 MB each, as absolute, `~/` or workspace-relative paths, https URLs or data URIs. One is picked at random per burst, and GIFs restart each time. Empty: nothing while typing |
| `effects.eraseImages` | [] | Images for `custom` while code is erased, within a line or as whole lines. Empty: nothing while erasing |
| `effects.finishImages` | [] | Images for `custom` for the finish burst. Empty: no finish burst |
| `effects.follow` | false | Bursts move with the replay point, where code is being typed or erased, instead of staying where they burst. The finish burst stays where the replay ended |
| `effects.restart` | false | Each new burst replaces the one on screen and starts from the beginning, instead of overlapping it |
| `effects.color` | preset | `preset`: green while typing, red while erasing. `syntax`: the syntax color of the code under the replay cursor |
| `effects.size` | 1 | Size as a multiple of the default |
| `effects.randomSize` | 0 (off) | Random size range in percent around `effects.size`. 30 means 70% to 130% |
| `effects.offsetX`, `effects.offsetY` | 0 | Moves every burst this many pixels right and down. Negative values move it left and up |
| `effects.randomOffset` | 0 (off) | Moves each burst up to this many pixels in a random direction |
| `effects.frequency` | 14 | Most bursts per second |
| `effects.count` | 9 | Particles per burst. The finish burst has five times as many |
| `effects.duration` | 700 | Milliseconds one burst stays where it was drawn. The finish burst lasts twice as long |
| `effects.shakeIntensity` | 2 | Shake distance in pixels |

`effects.customImages` from earlier versions still works for all three situations while the three lists above are empty.

Custom images are read once and sent with every burst, so small images (tens of KB) keep replays smooth. None of the numbers has an upper limit, but large counts, rates and durations keep many particles on screen at once and can slow the editor down. In untrusted workspaces, the effect images and numbers from the workspace settings are ignored.

Cursor effect extensions such as Power Mode react to every document change and draw at your own cursor, so during a replay they fire where you are, not where the code is typed. Use these settings instead, or pause that extension while you watch replays.

### Making custom images

Set `effects.particles` to `custom` and list images for each situation. Fill in only the ones you want: a situation whose list is empty shows nothing.

```jsonc
"editReplay.effects.particles": "custom",
"editReplay.effects.typeImages": ["~/fx/spark.gif", "~/fx/star.gif"],
"editReplay.effects.eraseImages": ["~/fx/smoke.gif"],
"editReplay.effects.finishImages": ["~/fx/firework.gif"]
```

| | Typing | Erasing within a line | Erasing whole lines | Finish burst |
|---|---|---|---|---|
| Drawn at | The replay cursor | Where the text is erased | The middle of the erased lines | The end of the last typed text |
| Box | 120 × 120 px | 120 × 120 px | A little larger than the erased lines | 420 × 420 px |
| Shown for | 700 ms | 700 ms | 700 ms | 1400 ms |

- Boxes scale with `effects.size`, and times follow `effects.duration`. The finish burst lasts twice as long, and at least 1 second.
- The image is fitted inside the box, centered, keeping its proportions. Square images work best. Draw them at twice the box size (240 px, 840 px) to stay sharp on high-DPI screens, within the 1 MB limit.
- The extension does not move, scale or fade the image. It appears, plays, and is removed when its time is up, so put the motion and the fade-out in the image itself: an animated GIF, APNG or WebP that turns transparent by the end. A static PNG simply pops in and out.
- Animations restart from the first frame at every burst. A looping animation keeps looping until it is removed, so a non-looping one about as long as the display time looks best.
- Use a transparent background. JPEG has none, so it shows as a rectangle.
- With `effects.color` set to `syntax`, only the image's shape (its transparency) is used, painted in the syntax color of the code. The image's own colors are ignored.

### Excluding folders

Add entries to the existing `editReplay.excludeFolders` list. Setting a new list replaces the defaults. Matching ignores case and accepts both slash styles.

| Entry | Folders skipped |
|---|---|
| `Generated` | Every folder named Generated |
| `Source/Generated` | Only that path under each watched folder. `Plugins/Source/Generated` stays visible |
| `./Cache` | Only Cache directly under each watched folder |
| `Plugins/*/Gen` | Gen under each direct child of Plugins |
| `**/Vendor` | Vendor at any depth |

These rules apply to the initial snapshot and to live edits. The most specific watched root wins when roots overlap. Adding an exclusion also skips matching replays already playing or queued.

### Watching folders outside the workspace

By default only the folders of the open workspace are watched. To watch another folder as well, for example shared code that lives next to the project, add it to `extraFolders`:

```json
"editReplay.extraFolders": ["../shared", "D:/libs/common"]
```

- Absolute paths are watched as they are. A leading `~` stands for your home folder.
- Relative paths are resolved against each watched workspace folder, so `../shared` in your user settings only applies to projects that have a `shared` folder next to them. Folders that do not exist are skipped.
- `include`, `excludeFolders`, `excludeFiles`, `maxFiles` and the filters below apply to these folders too.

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

- At startup the extension reads the watched files into memory once, as the "before" snapshot. The snapshot is kept compressed, at about a third of the size of the files. When more files match than `maxFiles`, the most recently modified ones are read.
- After that it relies on the operating system's file change notifications. Only the file that changed is compared, and nothing is polled.
- The replay starts after the file has been written, so it appears about half a second after the actual edit.
- Replay does not write to your files. File comparisons run locally. If you configure HTTPS images for custom particles, the extension requests those images over the network.
- In a workspace you have not trusted, workspace values of `extraFolders`, `include`, `maxFiles` and `maxFileSizeKB` are ignored, so a downloaded project cannot make the extension read files outside it.

## Limitations

- **Changes made inside VS Code are not replayed.** This covers your own saves and extensions that edit through the VS Code API. Agents built into the editor, such as Copilot agent mode or Cursor's agent, edit this way and already show their own edits.
- **Files with unsaved edits are skipped.**
- **Snapshot limit**: the snapshot keeps at most `maxFiles` files. When it is full, a file that changes takes the place of the one left unchanged the longest, and a file that is not in the snapshot is replayed from its second change.
- **Encodings**: files that are not UTF-8 are decoded with VS Code's encoding settings (`files.encoding`, `files.autoGuessEncoding`).
- **Source control filter tested with SVN only**: Git, Mercurial, Plastic SCM and Perforce are supported but not yet tested.
- **Remote setups untested**: the extension runs where the workspace is, but Remote SSH, WSL and Dev Containers have not been tested yet.
- **Logs**: details are written to the **Edit Replay** channel of the Output panel.

## 한국어

여러분, 아직도 손으로 직접 코딩하는 분은 없겠죠? 이 대 AI 시대에 코드는 더 이상 사람이 치지 않습니다. 저는 왼쪽에 코드, 오른쪽에 AI 에이전트를 펼쳐 두고 일하는데, 왼쪽 화면은 거의 죽은 거나 다름없습니다. AI는 열심히 코드를 고치고 있는데 제 왼쪽 창은 너무 조용해요! 저는 AI랑 대화만 하는데 옆에서 보면 열심히 코딩하는 것처럼 보이면 재밌겠다 싶어서 만들어 봤습니다.

원리는 간단합니다. 편집기 안이 아니라 밖에서 파일이 바뀌면 이를 감지해서, 바뀐 부분을 타이핑 애니메이션으로 재생합니다. 원래는 AI가 고칠 때만 보이게 하려 했는데, 소스 컨트롤 업데이트처럼 감시 중인 폴더의 파일이 바뀌면 그것도 같이 재생됩니다. 의도와는 조금 다르지만... 저는 나쁘지 않아서 그대로 기능으로 남겼습니다.

그래도 소스 컨트롤로 바뀐 건 거를 수 있게 `editReplay.skipSourceControl` 필터를 만들어 뒀습니다. 다만 SVN에서만 테스트해 봐서 다른 소스 컨트롤에서도 정확히 동작하는지는 모르겠습니다. 쓰시다가 이상하면 [이슈](https://github.com/popcorn-kim93/vscode-edit-replay/issues)로 알려 주세요. 수요가 있으면 그쪽 버그도 더 고쳐 보겠습니다.

여튼 감사합니다, 재밌게 써 주세요!

- **켜고 끄기**: 상태 표시줄의 **수정 재생** 버튼을 누르거나 `Ctrl+Alt+R`을 누릅니다.
- **감시 현황**은 상태 표시줄의 **수정 재생**에 마우스를 올리면 볼 수 있습니다. 현재 파일 수와 한도, 감시 폴더 수, 최근 스캔 시간이 표시됩니다. **스냅샷 압축 데이터**는 압축한 파일 내용의 크기이고 **스냅샷 버퍼 할당량**은 그 내용을 저장하는 버퍼가 확보한 공간의 합계입니다. 압축한 크기에 맞춰 저장하므로 두 값이 같은 것이 정상입니다. 파일 경로, 재생 대기열, 편집기 자체의 메모리, 압축 과정의 임시 버퍼는 포함하지 않습니다.
- **감시 중인 파일 목록 보기**는 툴팁의 링크나 명령 팔레트에서 열 수 있습니다. 파일 이름이나 경로(`Source/Camera.cpp` 등)로 검색하고 Enter를 누르면 해당 파일이 열립니다. 재생을 꺼도 목록은 갱신됩니다. 제외한 파일과 바이너리 파일, 크기 제한을 넘은 파일, `maxFiles` 한도로 밀려난 파일은 집계와 목록에서 빠집니다.
- **현재 재생 건너뛰기**는 상태 표시줄에서 재생 표시 옆의 건너뛰기 버튼을 누르거나 재생 탭을 닫으면 됩니다. 대기열에서 재생 중인 항목을 눌러도 됩니다. 대기 파일의 ×는 해당 항목만 뺍니다. 같은 파일의 다음 수정도 대기 중이라면 두 건을 함께 넘길 수 있습니다. 이후에 새로 들어오는 수정은 계속 재생됩니다.
- **폴더 제외**는 기존 `editReplay.excludeFolders` 목록에 추가하세요. `Generated`는 모든 위치, `Source/Generated`는 감시 폴더 바로 아래의 해당 경로, `./Cache`는 최상위 Cache만 제외합니다. `Plugins/*/Gen`, `**/Vendor`와 역슬래시 경로도 지원합니다. 각 감시 폴더가 기준이며 새 목록으로 교체하면 기본 제외 항목도 바뀝니다.
- **재생 방식**: 읽기 전용 재생 탭에서 진행하고, 키보드 포커스는 옮기지 않습니다. 지울 부분은 빨갛게 표시한 뒤 한 줄씩 지우고, 새 코드는 초록색으로 한 글자씩 씁니다.
- **입력 중일 때**: 들어온 수정은 대기열에 쌓였다가 입력을 멈추면 재생합니다. 쌓인 건수는 상태 표시줄에 **대기 N건**(재생 중에는 **재생 중 · 대기 N건**)으로 보이고, 마우스를 올리면 대기 중인 파일을 순서대로 보여 줍니다. 누르면 대기 목록이 열려서 바로 재생하거나, 파일을 골라 다음 순서로 재생하거나, 빼거나 비울 수 있습니다. 많이 밀리면 빠르게 재생해서 따라잡습니다. 기본은 가장 오래 기다린 수정이 10초 밀리면 2배, 20초면 4배, 30초면 6배이고, 파일이 하나뿐이어도 밀린 시간만큼 빨라집니다. `editReplay.catchUp.*`에서 단계마다 시간과 속도를 바꿀 수 있습니다. 대기열은 기본 20건까지 쌓이고, `editReplay.maxQueue`로 바꾸거나 0으로 제한을 없앨 수 있습니다. 재생 중에 키를 누르면 바로 멈춥니다.
- **작업 영역 밖 폴더**: 프로젝트 옆의 공용 소스처럼 작업 영역에 없는 폴더도 감시하려면 `editReplay.extraFolders`에 절대 경로나 작업 영역 폴더 기준 상대 경로(예: `../shared`)를 넣습니다.
- **필터**: 기본은 외부 변경을 전부 재생합니다. 소스 컨트롤 업데이트(Git, SVN, Mercurial, Plastic SCM, Perforce)를 거르려면 `editReplay.skipSourceControl`을 켜고, 여러 파일이 한꺼번에 바뀌는 변경을 거르려면 `editReplay.skipBulkChanges`를 10 정도로 둡니다.
- **이펙트**: 파티클 추가! 어디서 본 듯한(Power Mode) 이펙트도 넣었습니다. `editReplay.effects.particles`(sparks, pixels, stars, confetti, fire, custom), `editReplay.effects.shake`, `editReplay.effects.finishBurst`로 재생 커서의 파티클, 흔들림, 마무리 폭죽을 켤 수 있습니다. 파티클은 터진 자리에 남고, 줄이 통째로 지워지면 그 줄 위에서 줄 길이만큼 크게 터집니다. `effects.follow`를 켜면 파티클이 재생 지점을 따라 움직이고, `effects.restart`를 켜면 겹치지 않고 터질 때마다 처음부터 다시 시작합니다. `effects.color`를 `syntax`로 두면 타이핑 중인 코드의 구문 색으로 나오고, `custom`은 내 이미지(GIF 등)를 쓰고, 타이핑(`effects.typeImages`), 삭제(`effects.eraseImages`), 마무리 폭죽(`effects.finishImages`)마다 따로 넣을 수 있습니다. 비워 둔 상황에는 아무것도 띄우지 않습니다. 크기·빈도·입자 수·지속 시간·흔들림 폭, 터지는 위치 오프셋(`effects.offsetX`, `effects.offsetY`), 위치와 크기의 무작위 범위(`effects.randomOffset`, `effects.randomSize`)도 조절할 수 있습니다. 기본값은 stars 파티클·흔들림·마무리 폭죽이 켜져 있고, 파티클을 off로 두면 마무리 폭죽도 같이 꺼집니다. 내가 입력 중인 에디터에는 그리지 않습니다.
- **커스텀 이미지 만들기**: 이미지는 작성할 때 커서 위치, 지울 때 지워지는 자리, 여러 줄을 지울 때 그 줄들 가운데, 마무리 폭죽은 마지막 입력 위치에 뜹니다. 상자 크기는 작성과 삭제가 120px, 마무리 폭죽이 420px이고(`effects.size`배), 비율을 유지한 채 상자 안에 맞춥니다. 정사각형으로, 고해상도 화면을 생각하면 두 배 크기(240px, 840px)로 만드는 게 좋습니다. 보이는 시간은 700ms이고 마무리 폭죽은 1400ms입니다(`effects.duration` 기준). 확장이 이미지를 움직이거나 서서히 지우지 않으니, 움직임과 사라짐은 GIF·APNG·WebP 애니메이션 안에 넣고 반복하지 않게 만드는 게 가장 자연스럽습니다. 배경은 투명하게 하고(JPEG는 사각형으로 보임), `effects.color`가 `syntax`면 이미지의 모양만 쓰고 색은 코드 구문 색으로 칠합니다.
- **설정**: 설정 화면에서 `editReplay`를 검색합니다. VS Code가 한국어면 설명도 한국어로 나옵니다.

## License

MIT. Bundled third-party code and its license are listed in `ThirdPartyNotices.txt` inside the extension package.
