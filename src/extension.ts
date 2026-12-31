import * as vscode from 'vscode';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { setTimeout as delay } from 'node:timers/promises';
import { computeSegments, LineIndex, normalizeEol, type Segment } from './diffSegments';
import { buildFrames, catchUpSpeed, oldestSince, type CatchUpStage, type Frame, type Pace } from './frames';
import { decodeKnown, finishText, previewList } from './text';
import { ChangeLog, isReadOnlyMode, SOURCE_CONTROL_MARKERS, type FilterOptions } from './filters';
import { excludedByFile, excludedByFolder, fileMatchers, folderMatchers, isInside, pathKey, resolveExtraFolders, type FileMatcher } from './folders';
import { newest, TextCache } from './cache';
import { countLabel, snapshotSize, watchedFiles, type WatchedFile } from './monitor';
import { DEFAULT_EFFECTS, Effects, type CustomImages, type EffectOptions, type LineBlock } from './effects';
import { stableLineAbove } from './layout';
import { PRESETS } from './particles';

const SECTION = 'editReplay';
const SHOW_WATCHED = 'editReplay.showWatchedFiles';
const REPLAY_SCHEME = 'edit-replay';
const ENABLED_KEY = 'enabled';
const SELF_SAVE_WINDOW_MS = 3000;
const PRELOAD_CONCURRENCY = 32;
const FRAME_WAIT_MS = 500;
const QUEUE_TOOLTIP_MAX = 20;
const HOLD_MS = 1200;
const FADE_STEP_MS = 200;
const FADE_ALPHAS = [0.2, 0.13, 0.07, 0.03];
const FILTER_WINDOW_MS = 2000;

interface Settings {
  include: string;
  excludeFolders: string[];
  excludeFiles: string[];
  ignoreWorkspaceFolders: string[];
  extraFolders: string[];
  maxFiles: number;
  maxFileSizeKB: number;
  idleMs: number;
  charsPerSecond: number;
  deleteLinesPerSecond: number;
  maxDurationMs: number;
  openBeside: boolean;
  moveCursor: boolean;
  skipSourceControl: boolean;
  skipBulkChanges: number;
  maxQueue: number;
  catchUp: CatchUpStage[];
  debounceMs: number;
  effects: EffectOptions;
}

interface Root {
  label: string;
  base: vscode.WorkspaceFolder | vscode.Uri;
  fsPath: string;
}

interface Pending {
  uri: vscode.Uri;
  key: string;
  oldText: string;
  newText: string;
  at: number;
  since: number;
}

class Token extends AbortController {
  constructor(readonly item: Pending) {
    super();
  }

  stale = false;

  get cancelled(): boolean {
    return this.signal.aborted;
  }

  async pause(ms: number): Promise<void> {
    try {
      await delay(ms, undefined, { signal: this.signal });
    } catch (err) {
      if (!this.cancelled) throw err;
    }
  }
}

interface QueuePickItem extends vscode.QuickPickItem {
  action?: 'playNow' | 'next' | 'clear' | 'stop' | 'skipCurrent' | 'skipFile';
  key?: string;
  token?: Token;
  pending?: Pending;
}

interface Decorations {
  typed: vscode.TextEditorDecorationType;
  doomed: vscode.TextEditorDecorationType;
  caret: vscode.TextEditorDecorationType;
  fades: vscode.TextEditorDecorationType[];
}

function readSettings(): Settings {
  const c = vscode.workspace.getConfiguration(SECTION);
  return {
    include: c.get<string>('include') || '**/*',
    excludeFolders: c.get<string[]>('excludeFolders', []),
    excludeFiles: c.get<string[]>('excludeFiles', []),
    ignoreWorkspaceFolders: c.get<string[]>('ignoreWorkspaceFolders', []),
    extraFolders: c.get<string[]>('extraFolders', []),
    maxFiles: Math.max(1, c.get<number>('maxFiles', 20000)),
    maxFileSizeKB: c.get<number>('maxFileSizeKB', 1024),
    idleMs: c.get<number>('idleMs', 3000),
    charsPerSecond: Math.max(1, c.get<number>('charsPerSecond', 50)),
    deleteLinesPerSecond: Math.max(1, c.get<number>('deleteLinesPerSecond', 6)),
    maxDurationMs: durationLimit(c.get<number>('maxDurationMs', 8000)),
    openBeside: c.get<boolean>('openBeside', false),
    moveCursor: c.get<boolean>('moveCursor', false),
    skipSourceControl: c.get<boolean>('skipSourceControl', false),
    skipBulkChanges: Math.max(0, c.get<number>('skipBulkChanges', 0)),
    maxQueue: Math.max(0, Math.floor(Number(c.get<number>('maxQueue', 20))) || 0),
    catchUp: readCatchUp(c),
    debounceMs: Math.max(0, c.get<number>('debounceMs', 250)),
    effects: readEffects(c),
  };
}

function readCatchUp(c: vscode.WorkspaceConfiguration): CatchUpStage[] {
  if (!c.get<boolean>('catchUp.enabled', true)) return [];
  const defaults: Array<[number, number]> = [[10, 2], [20, 4], [30, 6]];
  return defaults.map(([seconds, speed], i) => ({
    seconds: Math.max(0, Number(c.get<number>(`catchUp.stage${i + 1}Seconds`, seconds)) || 0),
    speed: Math.max(1, Number(c.get<number>(`catchUp.stage${i + 1}Speed`, speed)) || 1),
  }));
}

function readCustomImages(c: vscode.WorkspaceConfiguration): CustomImages {
  const list = (key: string) => {
    const v = c.get<unknown>(key, []);
    return Array.isArray(v) ? v.filter((e): e is string => typeof e === 'string' && e.trim() !== '') : [];
  };
  const sets: CustomImages = { type: list('effects.typeImages'), erase: list('effects.eraseImages'), finish: list('effects.finishImages') };
  if (sets.type.length + sets.erase.length + sets.finish.length > 0) return sets;
  const legacy = list('effects.customImages');
  return { type: legacy, erase: legacy, finish: legacy };
}

function readEffects(c: vscode.WorkspaceConfiguration): EffectOptions {
  const d = DEFAULT_EFFECTS;
  const num = (key: string, fallback: number) => {
    const v = Number(c.get<number>(key, fallback));
    return Number.isFinite(v) ? Math.max(0, v) : fallback;
  };
  const signed = (key: string, fallback: number) => {
    const v = Number(c.get<number>(key, fallback));
    return Number.isFinite(v) ? v : fallback;
  };
  const particles = c.get<string>('effects.particles', d.particles);
  return {
    particles: particles === 'custom' || (PRESETS as readonly string[]).includes(particles) ? (particles as EffectOptions['particles']) : 'off',
    color: c.get<string>('effects.color') === 'syntax' ? 'syntax' : 'preset',
    customImages: readCustomImages(c),
    size: num('effects.size', d.size),
    frequency: num('effects.frequency', d.frequency),
    count: Math.round(num('effects.count', d.count)),
    durationMs: num('effects.duration', d.durationMs),
    shake: c.get<boolean>('effects.shake', d.shake),
    shakeIntensity: num('effects.shakeIntensity', d.shakeIntensity),
    finishBurst: c.get<boolean>('effects.finishBurst', d.finishBurst),
    follow: c.get<boolean>('effects.follow', d.follow),
    restart: c.get<boolean>('effects.restart', d.restart),
    offsetX: signed('effects.offsetX', d.offsetX),
    offsetY: signed('effects.offsetY', d.offsetY),
    randomOffset: num('effects.randomOffset', d.randomOffset),
    randomSize: num('effects.randomSize', d.randomSize),
  };
}

function reduceMotion(): boolean {
  return vscode.workspace.getConfiguration('workbench').get<string>('reduceMotion') === 'on';
}

function durationLimit(ms: number): number {
  return Math.max(0, ms);
}

function scopeChanged(a: Settings, b: Settings): boolean {
  return (
    a.include !== b.include ||
    a.maxFileSizeKB !== b.maxFileSizeKB ||
    a.maxFiles !== b.maxFiles ||
    a.excludeFolders.join('|') !== b.excludeFolders.join('|') ||
    a.excludeFiles.join('|') !== b.excludeFiles.join('|') ||
    a.ignoreWorkspaceFolders.join('|') !== b.ignoreWorkspaceFolders.join('|') ||
    a.extraFolders.join('|') !== b.extraFolders.join('|')
  );
}

function cacheKey(uri: vscode.Uri): string {
  return pathKey(uri.fsPath);
}

function isDirectory(p: string): Promise<boolean> {
  return fs.stat(p).then(
    (st) => st.isDirectory(),
    () => false,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function forEachLimit<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

function waitForText(doc: vscode.TextDocument, text: string, timeoutMs: number, token: Token): Promise<boolean> {
  if (token.cancelled) return Promise.resolve(false);
  if (normalizeEol(doc.getText()) === text) return Promise.resolve(true);
  return new Promise((resolve) => {
    const cancel = () => finish(false);
    function finish(matched: boolean): void {
      clearTimeout(timer);
      token.signal.removeEventListener('abort', cancel);
      sub.dispose();
      resolve(matched);
    }
    const sub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document !== doc || normalizeEol(doc.getText()) !== text) return;
      finish(true);
    });
    const timer = setTimeout(cancel, timeoutMs);
    token.signal.addEventListener('abort', cancel, { once: true });
  });
}

function createDecorations(): Decorations {
  const make = (o: vscode.DecorationRenderOptions) => vscode.window.createTextEditorDecorationType(o);
  return {
    typed: make({ backgroundColor: 'rgba(80, 200, 120, 0.28)' }),
    doomed: make({
      backgroundColor: 'rgba(255, 80, 80, 0.25)',
      textDecoration: 'line-through',
    }),
    caret: make({
      borderColor: new vscode.ThemeColor('editorCursor.foreground'),
      borderStyle: 'solid',
      borderWidth: '0 2px 0 0',
    }),
    fades: FADE_ALPHAS.map((a) => make({ backgroundColor: `rgba(80, 200, 120, ${a})` })),
  };
}

class ReplayContent implements vscode.TextDocumentContentProvider {
  private readonly texts = new Map<string, string>();
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? '';
  }

  set(uri: vscode.Uri, text: string): void {
    this.texts.set(uri.toString(), text);
    this.emitter.fire(uri);
  }

  forget(uri: vscode.Uri): void {
    this.texts.delete(uri.toString());
  }

  dispose(): void {
    this.emitter.dispose();
  }
}

class Replayer implements vscode.Disposable {
  private settings = readSettings();
  private enabled: boolean;
  private readonly cache = new TextCache();
  private readonly reads = new Map<string, symbol>();
  private monitorTimer?: NodeJS.Timeout;
  private lastScanMs?: number;
  private watchedPick?: vscode.QuickPick<WatchedFile>;
  private displayedRevision = -1;
  private pathSearch = false;
  private readonly created = new Set<string>();
  private readonly debounceTimers = new Map<string, NodeJS.Timeout>();
  private readonly selfSaves = new Map<string, number>();
  private readonly lastEventAt = new Map<string, number>();
  private readonly changes = new ChangeLog();
  private queue: Pending[] = [];
  private watchers: vscode.Disposable[] = [];
  private sourceControlWatchers: vscode.Disposable[] = [];
  private readonly watchedMarkers = new Set<string>();
  private sourceControlGeneration = 0;
  private roots: Root[] = [];
  private rootPaths: string[] = [];
  private folderRules = folderMatchers([]);
  private excludeFileMatchers: FileMatcher[] = [];
  private replayColumn?: vscode.ViewColumn;
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly content = new ReplayContent();
  private readonly deco = createDecorations();
  private readonly mainItem = vscode.window.createStatusBarItem(`${SECTION}.main`, vscode.StatusBarAlignment.Right, 100);
  private readonly queueItem = vscode.window.createStatusBarItem(`${SECTION}.queue`, vscode.StatusBarAlignment.Right, 99);
  private readonly skipItem = vscode.window.createStatusBarItem(`${SECTION}.skipCurrent`, vscode.StatusBarAlignment.Right, 98);
  private readonly log = vscode.window.createOutputChannel('Edit Replay', { log: true });
  private readonly effects = new Effects(this.log);
  private current?: Token;
  private playingSpeed = 1;
  private dropped = 0;
  private queuePick?: vscode.QuickPick<QueuePickItem>;
  private force = false;
  private lastActivity = 0;
  private pumpTimer?: NodeJS.Timeout;
  private preloading = false;
  private preloadTimes?: Map<string, number>;
  private generation = 0;
  private replaySeq = 0;
  private limitWarned = false;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.enabled = context.globalState.get<boolean>(ENABLED_KEY, true);
    this.mainItem.command = `${SECTION}.toggle`;
    this.mainItem.name = 'Edit Replay';
    this.queueItem.name = vscode.l10n.t('Edit Replay queue');
    this.skipItem.name = vscode.l10n.t('Skip current replay');
    this.skipItem.tooltip = this.skipItem.name;
    this.skipItem.text = '$(debug-step-over)';
    this.skipItem.command = `${SECTION}.skipCurrent`;

    this.subscriptions.push(
      vscode.workspace.registerTextDocumentContentProvider(REPLAY_SCHEME, this.content),
      vscode.commands.registerCommand(`${SECTION}.toggle`, () => this.toggle()),
      vscode.commands.registerCommand(`${SECTION}.playNow`, () => this.playNow()),
      vscode.commands.registerCommand(`${SECTION}.skip`, () => this.skip()),
      vscode.commands.registerCommand(`${SECTION}.skipCurrent`, () => this.skipCurrent()),
      vscode.commands.registerCommand(`${SECTION}.skipFile`, () => this.skipCurrent(true)),
      vscode.commands.registerCommand(`${SECTION}.showQueue`, () => this.showQueue()),
      vscode.commands.registerCommand(SHOW_WATCHED, (query) => this.showWatchedFiles(typeof query === 'string' ? query : '')),
      vscode.commands.registerCommand(`${SECTION}.rebuildCache`, () => this.rebuild()),
      vscode.workspace.onWillSaveTextDocument((e) => this.rememberSave(e.document.uri)),
      vscode.workspace.onDidSaveTextDocument((d) => this.rememberSave(d.uri)),
      vscode.workspace.onDidChangeTextDocument((e) => {
        const scheme = e.document.uri.scheme;
        if (scheme !== 'file' && scheme !== 'untitled') return;
        if (e.contentChanges.length > 0 && e.document.isDirty) this.markActivity();
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.kind === vscode.TextEditorSelectionChangeKind.Keyboard) this.markActivity();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(SECTION)) this.reloadSettings();
        else if (e.affectsConfiguration('workbench.reduceMotion')) this.applyEffects();
      }),
      vscode.workspace.onDidGrantWorkspaceTrust(() => this.reloadSettings()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => void this.rebuild()),
    );

    this.applyEffects();
    this.updateStatus();
    void this.rebuild();
  }

  dispose(): void {
    this.generation++;
    this.sourceControlGeneration++;
    this.cancelCurrent();
    clearTimeout(this.pumpTimer);
    clearTimeout(this.monitorTimer);
    this.reads.clear();
    for (const t of this.debounceTimers.values()) clearTimeout(t);
    this.disposeWatchers();
    this.disposeSourceControlWatchers();
    for (const d of this.subscriptions) d.dispose();
    for (const d of [this.deco.typed, this.deco.doomed, this.deco.caret, ...this.deco.fades]) d.dispose();
    this.effects.dispose();
    this.content.dispose();
    this.mainItem.dispose();
    this.queueItem.dispose();
    this.skipItem.dispose();
    this.queuePick?.dispose();
    this.watchedPick?.dispose();
    this.log.dispose();
  }

  private async toggle(): Promise<void> {
    this.enabled = !this.enabled;
    await this.context.globalState.update(ENABLED_KEY, this.enabled);
    if (!this.enabled) this.skip();
    this.updateStatus();
    vscode.window.setStatusBarMessage(this.enabled ? vscode.l10n.t('Edit Replay: on') : vscode.l10n.t('Edit Replay: off'), 2000);
    this.log.info(this.enabled ? vscode.l10n.t('Turned on') : vscode.l10n.t('Turned off'));
  }

  private playNow(): void {
    this.force = true;
    this.pump();
  }

  private skip(): void {
    this.queue = [];
    this.force = false;
    this.dropped = 0;
    this.cancelCurrent();
    this.updateStatus();
  }

  private clearQueue(): void {
    this.queue = [];
    this.force = false;
    this.dropped = 0;
    this.updateStatus();
  }

  private skipCurrent(includeQueued = false): void {
    if (!this.current) return;
    this.cancelCurrent();
    if (includeQueued) this.removeQueued(this.current.item.key);
    // play() closes the virtual tab and pump() advances after cleanup.
  }

  private removeQueued(key: string): void {
    this.queue = this.queue.filter((p) => p.key !== key);
    if (this.queue.length === 0) this.force = false;
    this.updateStatus();
  }

  private playNext(key: string): void {
    const i = this.queue.findIndex((p) => p.key === key);
    if (i < 0) return;
    this.queue.unshift(...this.queue.splice(i, 1));
    this.playNow();
  }

  private trimQueue(): void {
    const max = this.settings.maxQueue;
    while (max > 0 && this.queue.length > max) {
      const dropped = this.queue.shift()!;
      this.dropped++;
      this.log.info(vscode.l10n.t('Queue full, dropped: {0}', dropped.uri.fsPath));
    }
  }


  private cancelCurrent(): void {
    this.current?.abort();
  }

  private reloadSettings(): void {
    const prev = this.settings;
    this.settings = readSettings();
    this.applyEffects();
    if (scopeChanged(prev, this.settings)) void this.rebuild();
    else if (prev.skipSourceControl !== this.settings.skipSourceControl) void this.refreshSourceControlWatchers();
    if (prev.maxQueue !== this.settings.maxQueue) {
      this.trimQueue();
      this.updateStatus();
    }
  }

  private applyEffects(): void {
    this.effects.configure(this.settings.effects, reduceMotion());
  }

  private rememberSave(uri: vscode.Uri): void {
    const now = Date.now();
    if (this.selfSaves.size > 64) {
      for (const [key, at] of this.selfSaves) if (now - at >= SELF_SAVE_WINDOW_MS) this.selfSaves.delete(key);
    }
    this.selfSaves.set(cacheKey(uri), now);
  }

  private markActivity(): void {
    this.lastActivity = Date.now();
    this.force = false;
    if (this.current) this.cancelCurrent();
    if (this.queue.length > 0) this.pump();
  }

  private targetFolders(): readonly vscode.WorkspaceFolder[] {
    const all = vscode.workspace.workspaceFolders ?? [];
    const ignored = new Set(this.settings.ignoreWorkspaceFolders.map((n) => n.toLowerCase()));
    return all.filter((f) => !ignored.has(f.name.toLowerCase()));
  }

  private isExcluded(uri: vscode.Uri): boolean {
    return (
      excludedByFolder(uri.fsPath, this.rootPaths, this.folderRules) ||
      excludedByFile(uri.fsPath, this.rootPaths, this.excludeFileMatchers)
    );
  }

  private disposeWatchers(): void {
    for (const w of this.watchers) w.dispose();
    this.watchers = [];
  }

  private disposeSourceControlWatchers(): void {
    for (const w of this.sourceControlWatchers) w.dispose();
    this.sourceControlWatchers = [];
    this.watchedMarkers.clear();
  }

  private async refreshSourceControlWatchers(): Promise<void> {
    const gen = ++this.sourceControlGeneration;
    this.disposeSourceControlWatchers();
    if (!this.settings.skipSourceControl) return;
    const roots = this.roots;
    for (const root of roots) {
      for (const marker of SOURCE_CONTROL_MARKERS) {
        for (const pattern of marker.patterns) this.watchSourceControl(root.base, `**/${marker.dir}/${pattern}`);
      }
    }
    for (const root of roots) {
      const uri = root.base instanceof vscode.Uri ? root.base : root.base.uri;
      if (uri.scheme === 'file') await this.watchParentSourceControl(root.fsPath, gen);
      if (gen !== this.sourceControlGeneration) return;
    }
  }

  private async resolveRoots(): Promise<Root[]> {
    const folders = this.targetFolders();
    const roots: Root[] = folders.map((f) => ({ label: f.name, base: f, fsPath: f.uri.fsPath }));
    const bases = folders.filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath);
    for (const dir of resolveExtraFolders(this.settings.extraFolders, bases, os.homedir())) {
      if (roots.some((r) => isInside(dir, r.fsPath))) {
        this.log.info(vscode.l10n.t('Extra folder is already watched: {0}', dir));
        continue;
      }
      if (!(await isDirectory(dir))) {
        this.log.info(vscode.l10n.t('Extra folder not found, skipped: {0}', dir));
        continue;
      }
      roots.push({ label: dir, base: vscode.Uri.file(dir), fsPath: dir });
    }
    return roots;
  }

  private async rebuild(): Promise<void> {
    const gen = ++this.generation;
    this.disposeWatchers();
    this.preloading = true;
    this.lastScanMs = undefined;
    this.reads.clear();
    this.cache.clear();
    this.cache.capacity = this.settings.maxFiles;
    this.folderRules = folderMatchers(this.settings.excludeFolders);
    this.excludeFileMatchers = fileMatchers(this.settings.excludeFiles);
    const roots = await this.resolveRoots();
    if (gen !== this.generation) return;
    this.roots = roots;
    this.rootPaths = roots.map((r) => r.fsPath);
    this.queue = this.queue.filter((item) => !this.isExcluded(item.uri));
    if (!this.queue.length) this.force = false;
    if (this.current && this.isExcluded(this.current.item.uri)) this.cancelCurrent();
    this.updateStatus();

    for (const root of roots) {
      const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root.base, this.settings.include));
      w.onDidChange((u) => this.onFsEvent(u, false));
      w.onDidCreate((u) => this.onFsEvent(u, true));
      w.onDidDelete((u) => this.onDeleted(cacheKey(u)));
      this.watchers.push(w);
    }
    await this.refreshSourceControlWatchers();
    if (gen !== this.generation) return;

    const mtimes = new Map<string, number>();
    this.preloadTimes = mtimes;
    const started = Date.now();
    let total = 0;
    try {
      const limit = this.settings.maxFiles;
      let { uris, capped } = await this.listFiles(roots, limit + 1);
      if (gen !== this.generation) return;
      if (capped || uris.length > limit) {
        uris = (await this.listFiles(roots)).uris;
        if (gen !== this.generation) return;
        total = uris.length;
        if (uris.length > limit) uris = await this.mostRecent(uris, limit, gen);
        if (gen !== this.generation) return;
      }
      await forEachLimit(uris, PRELOAD_CONCURRENCY, async (uri) => {
        if (gen !== this.generation) return;
        const key = cacheKey(uri);
        if (this.cache.has(key)) return;
        const read = await this.readSnapshot(uri, key);
        if (read && gen === this.generation && !this.cache.has(key)) {
          this.dropEvicted(this.cache.set(key, read.text, uri.fsPath));
          mtimes.set(key, read.mtime);
          this.scheduleMonitorUpdate();
        }
      });
    } catch (err) {
      this.log.error(vscode.l10n.t('Snapshot failed: {0}', String(err)));
    }
    if (gen !== this.generation) return;
    this.preloadTimes = undefined;
    this.cache.reorder([...mtimes].sort((a, b) => a[1] - b[1]).map(([key]) => key));
    this.preloading = false;
    this.lastScanMs = Date.now() - started;
    this.updateStatus();
    const names = roots.map((r) => r.label).join(', ') || vscode.l10n.t('(none)');
    this.log.info(
      vscode.l10n.t(
        'Watching: {0} / snapshot of {1} files, {2} compressed, {3} allocated for buffers / {4} ms',
        names, this.cache.size, snapshotSize(this.cache.byteSize()), snapshotSize(this.cache.allocatedByteSize()), this.lastScanMs,
      ),
    );
    if (total > this.settings.maxFiles) this.warnLimit(total);
  }

  private async listFiles(roots: readonly Root[], max?: number): Promise<{ uris: vscode.Uri[]; capped: boolean }> {
    const uris: vscode.Uri[] = [];
    const seen = new Set<string>();
    let capped = false;
    for (const root of roots) {
      const remaining = max === undefined ? undefined : max - uris.length;
      if (remaining !== undefined && remaining <= 0) {
        capped = true;
        break;
      }
      const found = await vscode.workspace.findFiles(new vscode.RelativePattern(root.base, this.settings.include), this.folderRules.searchExclude, remaining);
      if (remaining !== undefined && found.length >= remaining) capped = true;
      for (const uri of found) {
        const key = cacheKey(uri);
        if (seen.has(key) || this.isExcluded(uri)) continue;
        seen.add(key);
        uris.push(uri);
      }
    }
    return { uris, capped };
  }

  private async mostRecent(uris: readonly vscode.Uri[], limit: number, gen: number): Promise<vscode.Uri[]> {
    const maxBytes = this.settings.maxFileSizeKB * 1024;
    const stamped: Array<{ uri: vscode.Uri; mtime: number }> = [];
    await forEachLimit(uris, PRELOAD_CONCURRENCY, async (uri) => {
      if (gen !== this.generation) return;
      try {
        const st = await fs.stat(uri.fsPath);
        if (st.isFile() && st.size <= maxBytes) stamped.push({ uri, mtime: st.mtimeMs });
      } catch {
        return;
      }
    });
    return newest(stamped, limit).map((s) => s.uri);
  }

  private warnLimit(total: number): void {
    const message = vscode.l10n.t(
      'Edit Replay: {0} files match, more than "maxFiles" ({1}). The {1} most recently modified are in the snapshot. Another file takes the place of the one unchanged the longest when it changes, and replays from its second change.',
      total,
      this.settings.maxFiles,
    );
    this.log.warn(message);
    if (this.limitWarned) return;
    this.limitWarned = true;
    const open = vscode.l10n.t('Open Settings');
    void vscode.window.showWarningMessage(message, open).then((choice) => {
      if (choice === open) void vscode.commands.executeCommand('workbench.action.openSettings', SECTION);
    });
  }

  private async watchParentSourceControl(rootPath: string, gen: number): Promise<void> {
    let dir = path.dirname(rootPath);
    if (dir === rootPath) return;
    const found = new Set<string>();
    while (found.size < SOURCE_CONTROL_MARKERS.length) {
      const patterns: Array<[vscode.Uri, string]> = [];
      for (const marker of SOURCE_CONTROL_MARKERS) {
        if (found.has(marker.dir)) continue;
        const markerDir = path.join(dir, marker.dir);
        if (!(await isDirectory(markerDir))) continue;
        found.add(marker.dir);
        for (const pattern of marker.patterns) patterns.push([vscode.Uri.file(markerDir), pattern]);
      }
      if (gen !== this.sourceControlGeneration) return;
      for (const [base, pattern] of patterns) this.watchSourceControl(base, pattern);
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }

  private watchSourceControl(base: vscode.WorkspaceFolder | vscode.Uri, pattern: string): void {
    const baseUri = base instanceof vscode.Uri ? base : base.uri;
    const key = `${cacheKey(baseUri)}|${pattern}`;
    if (this.watchedMarkers.has(key)) return;
    this.watchedMarkers.add(key);
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(base, pattern));
    w.onDidChange(() => this.onSourceControlEvent());
    w.onDidCreate(() => this.onSourceControlEvent());
    w.onDidDelete(() => this.onSourceControlEvent());
    this.sourceControlWatchers.push(w);
  }

  private async isReadOnly(uri: vscode.Uri): Promise<boolean> {
    try {
      return isReadOnlyMode((await fs.stat(uri.fsPath)).mode);
    } catch {
      return false;
    }
  }

  private dropEvicted(keys: string[]): void {
    for (const key of keys) this.log.debug(vscode.l10n.t('Snapshot full, left out the file unchanged the longest: {0}', key));
  }

  private onDeleted(key: string): void {
    clearTimeout(this.debounceTimers.get(key));
    this.debounceTimers.delete(key);
    this.created.delete(key);
    this.lastEventAt.delete(key);
    this.reads.delete(key);
    this.removeSnapshot(key);
  }

  private removeSnapshot(key: string): void {
    if (!this.cache.has(key)) return;
    this.cache.delete(key);
    this.preloadTimes?.delete(key);
    this.scheduleMonitorUpdate();
  }

  private async readSnapshot(uri: vscode.Uri, key: string): Promise<{ text: string; mtime: number } | undefined> {
    // A delete, a rebuild or a newer read must win over a late file read.
    const id = Symbol();
    this.reads.set(key, id);
    const read = await this.readFile(uri);
    if (this.reads.get(key) !== id) return undefined;
    this.reads.delete(key);
    if (!read) this.removeSnapshot(key);
    return read;
  }

  private async readFile(uri: vscode.Uri): Promise<{ text: string; mtime: number } | undefined> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const st = await fs.stat(uri.fsPath);
        if (!st.isFile() || st.size > this.settings.maxFileSizeKB * 1024) return undefined;
        const text = await this.decode(uri, await fs.readFile(uri.fsPath));
        return text === undefined ? undefined : { text, mtime: st.mtimeMs };
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') return undefined;
        await sleep(80);
      }
    }
    return undefined;
  }

  private async decode(uri: vscode.Uri, bytes: Uint8Array): Promise<string | undefined> {
    const known = decodeKnown(bytes);
    if (known !== null) return known;
    try {
      return finishText(await vscode.workspace.decode(bytes, { uri }));
    } catch {
      return undefined;
    }
  }

  private filterOptions(): FilterOptions {
    return {
      windowMs: FILTER_WINDOW_MS,
      skipSourceControl: this.settings.skipSourceControl,
      bulkThreshold: this.settings.skipBulkChanges,
    };
  }

  private filtersOn(): boolean {
    return this.settings.skipSourceControl || this.settings.skipBulkChanges > 0;
  }

  private dropFiltered(item: Pending): boolean {
    const reason = this.changes.skipReason(item.at, this.filterOptions());
    if (!reason) return false;
    this.log.info(
      reason === 'sourceControl'
        ? vscode.l10n.t('Skipped, changed by source control: {0}', item.uri.fsPath)
        : vscode.l10n.t('Skipped, part of a bulk change: {0}', item.uri.fsPath),
    );
    return true;
  }

  private applyFilters(): void {
    if (!this.filtersOn() || this.queue.length === 0) return;
    const before = this.queue.length;
    this.queue = this.queue.filter((item) => !this.dropFiltered(item));
    if (this.queue.length !== before) this.updateStatus();
  }

  private onSourceControlEvent(): void {
    this.changes.recordSourceControl(Date.now());
    this.applyFilters();
  }

  private onFsEvent(uri: vscode.Uri, created: boolean): void {
    if (uri.scheme !== 'file' || this.isExcluded(uri)) return;
    const key = cacheKey(uri);
    const now = Date.now();
    this.lastEventAt.set(key, now);
    this.changes.recordFile(key, now);
    this.applyFilters();
    if (created) this.created.add(key);
    clearTimeout(this.debounceTimers.get(key));
    this.debounceTimers.set(
      key,
      setTimeout(() => {
        this.debounceTimers.delete(key);
        void this.onSettled(uri, key);
      }, this.settings.debounceMs),
    );
  }

  private async onSettled(uri: vscode.Uri, key: string): Promise<void> {
    const wasCreated = this.created.delete(key);
    const at = this.lastEventAt.get(key) ?? Date.now();
    this.lastEventAt.delete(key);
    if (this.isExcluded(uri)) return;
    const gen = this.generation;
    const newText = (await this.readSnapshot(uri, key))?.text;
    if (gen !== this.generation || newText === undefined) return;

    const oldText = this.cache.has(key) ? this.cache.get(key)! : wasCreated ? '' : undefined;
    if (oldText === newText && this.cache.has(key)) this.cache.touch(key, uri.fsPath);
    else this.dropEvicted(this.cache.set(key, newText, uri.fsPath));
    this.preloadTimes?.delete(key);
    this.scheduleMonitorUpdate();

    const savedAt = this.selfSaves.get(key);
    if (savedAt !== undefined && Date.now() - savedAt < SELF_SAVE_WINDOW_MS) return;
    if (!this.enabled || oldText === undefined || oldText === newText) return;
    if (this.settings.skipSourceControl && (await this.isReadOnly(uri))) {
      this.log.info(vscode.l10n.t('Skipped, the file is read-only, as after a Perforce sync: {0}', uri.fsPath));
      return;
    }

    if (gen !== this.generation) return;
    const existing = this.queue.find((p) => p.key === key);
    if (existing) {
      existing.newText = newText;
      existing.at = at;
    } else {
      const item: Pending = { uri, key, oldText, newText, at, since: at };
      if (this.filtersOn() && this.dropFiltered(item)) return;
      this.queue.push(item);
      this.trimQueue();
    }
    this.log.info(vscode.l10n.t('Change detected: {0}', uri.fsPath));
    this.pump();
  }

  private pump(): void {
    clearTimeout(this.pumpTimer);
    this.pumpTimer = undefined;
    if (this.current || !this.enabled || this.queue.length === 0) {
      this.updateStatus();
      return;
    }
    this.applyFilters();
    if (this.queue.length === 0) {
      this.updateStatus();
      return;
    }
    const now = Date.now();
    const idleWait = this.force ? 0 : this.lastActivity + this.settings.idleMs - now;
    const holdWait = this.filtersOn() ? this.queue[0].at + FILTER_WINDOW_MS - now : 0;
    const wait = Math.max(idleWait, holdWait);
    if (wait > 0) {
      this.pumpTimer = setTimeout(() => this.pump(), wait + 50);
      this.updateStatus();
      return;
    }

    const item = this.queue.shift()!;
    this.current = new Token(item);
    this.playingSpeed = catchUpSpeed((Date.now() - oldestSince(item.since, this.queue)) / 1000, this.settings.catchUp);
    this.updateStatus();
    this.play(item, this.current)
      .catch((err) => this.log.error(vscode.l10n.t('Replay failed: {0} {1}', item.uri.fsPath, String(err))))
      .finally(() => {
        this.playingSpeed = 1;
        this.current = undefined;
        if (this.queue.length === 0) this.force = false;
        this.pump();
      });
  }

  private pickColumn(realDoc: vscode.TextDocument): { column: vscode.ViewColumn; beside: boolean } {
    const groups = vscode.window.tabGroups;
    const activeColumn = groups.activeTabGroup.viewColumn;
    const shown = vscode.window.visibleTextEditors.filter((e) => e.document === realDoc && e.viewColumn !== undefined);
    const inPlace = shown.find((e) => e.viewColumn === activeColumn) ?? shown[0];
    if (inPlace?.viewColumn) return { column: inPlace.viewColumn, beside: false };
    if (!this.settings.openBeside) return { column: activeColumn, beside: false };
    const others = groups.all.filter((g) => g.viewColumn !== activeColumn);
    const target = others.find((g) => g.viewColumn === this.replayColumn) ?? others[0];
    return { column: target ? target.viewColumn : vscode.ViewColumn.Beside, beside: true };
  }

  private replayUriFor(real: vscode.Uri, oldText: string): vscode.Uri {
    const slash = real.path.lastIndexOf('/');
    const path = `${real.path.slice(0, slash + 1)}▶ ${real.path.slice(slash + 1)}`;
    // VS Code can keep the model alive after its tab closes. Reuse it only
    // at the exact starting text. A skipped replay may still be mid-frame.
    const docs = vscode.workspace.textDocuments;
    for (let i = docs.length - 1; i >= 0; i--) {
      const doc = docs[i];
      if (doc.isClosed || doc.uri.scheme !== REPLAY_SCHEME || doc.uri.path !== path) continue;
      if (this.tabsOf(doc.uri).length === 0 && normalizeEol(doc.getText()) === oldText) return doc.uri;
      break;
    }
    return vscode.Uri.from({ scheme: REPLAY_SCHEME, path, query: String(++this.replaySeq) });
  }

  private tabsOf(uri: vscode.Uri): vscode.Tab[] {
    const target = uri.toString();
    return vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === target);
  }

  private async closeTabsOf(uri: vscode.Uri): Promise<void> {
    const tabs = this.tabsOf(uri);
    if (tabs.length > 0) await vscode.window.tabGroups.close(tabs, true);
  }

  private pace(text: string): Pace {
    return {
      charsPerSecond: this.settings.charsPerSecond,
      deleteLinesPerSecond: this.settings.deleteLinesPerSecond,
      maxDurationMs: this.settings.maxDurationMs,
      minFrameMs: 30 + Math.floor(text.length / 20000) * 10,
      speed: this.playingSpeed,
    };
  }

  private async play(item: Pending, token: Token): Promise<void> {
    const realDoc = await vscode.workspace.openTextDocument(item.uri);
    if (token.cancelled) return;
    if (realDoc.isDirty) {
      this.log.info(vscode.l10n.t('Skipped, the file has unsaved edits: {0}', item.uri.fsPath));
      return;
    }
    if (!(await this.settle(realDoc, item, token))) {
      if (token.cancelled) return;
      this.log.info(vscode.l10n.t('Skipped, the editor content differs from the disk: {0}', item.uri.fsPath));
      return;
    }
    if (token.cancelled) return;
    const segs = computeSegments(item.oldText, item.newText);
    if (segs.length === 0 || token.cancelled) return;

    const realChanged = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document !== realDoc || e.contentChanges.length === 0) return;
      if (e.document.isDirty) token.abort();
      else token.stale = true;
    });
    const replayUri = this.replayUriFor(item.uri, item.oldText);
    const replayKey = replayUri.toString();
    const isReplayTab = (t: vscode.Tab) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === replayKey;
    const tabWatch = vscode.window.tabGroups.onDidChangeTabs((e) => {
      if (!e.closed.some(isReplayTab)) return;
      if (vscode.window.tabGroups.all.some((g) => g.tabs.some(isReplayTab))) return;
      token.abort();
      this.log.info(vscode.l10n.t('Replay tab closed, skipped this replay: {0}', item.uri.fsPath));
    });
    let realEditor: vscode.TextEditor | undefined;
    try {
      this.content.set(replayUri, item.oldText);
      let replayDoc = await vscode.workspace.openTextDocument(replayUri);
      if (token.cancelled) return;
      if (replayDoc.languageId !== realDoc.languageId) {
        replayDoc = await vscode.languages.setTextDocumentLanguage(replayDoc, realDoc.languageId);
        if (token.cancelled) return;
      }
      const activeColumn = vscode.window.tabGroups.activeTabGroup.viewColumn;
      const { column, beside } = this.pickColumn(realDoc);
      const replayEditor = await vscode.window.showTextDocument(replayDoc, { viewColumn: column, preserveFocus: true, preview: false });
      if (beside) this.replayColumn = replayEditor.viewColumn ?? this.replayColumn;
      this.log.info(
        vscode.l10n.t(
          'Replaying in editor group {0} (you are in group {1}, {2}): {3}',
          replayEditor.viewColumn ?? '?',
          activeColumn,
          beside ? vscode.l10n.t('beside') : vscode.l10n.t('in place'),
          item.uri.fsPath,
        ),
      );

      const last = await this.runFrames(replayEditor, replayUri, item, segs, token);
      tabWatch.dispose();
      if (!last || token.cancelled) return;
      if (token.stale || normalizeEol(realDoc.getText()) !== item.newText) {
        this.log.info(vscode.l10n.t('The file changed again during the replay, the next replay continues from here: {0}', item.uri.fsPath));
        return;
      }

      const topLine = replayEditor.visibleRanges[0]?.start.line ?? 0;
      realEditor = await vscode.window.showTextDocument(realDoc, {
        viewColumn: replayEditor.viewColumn ?? column,
        preserveFocus: true,
        preview: true,
      });
      realEditor.revealRange(new vscode.Range(topLine, 0, topLine, 0), vscode.TextEditorRevealType.AtTop);
      await this.closeTabsOf(replayUri);
      if (token.cancelled) return;
      const end = new LineIndex(item.newText).position(last.typed.length > 0 ? last.typed[last.typed.length - 1][1] : last.focus);
      this.effects.finish(realEditor, new vscode.Position(end.line, end.character));
      await this.fadeHighlight(realEditor, item.newText, last.typed, token);
    } finally {
      this.effects.stop();
      realChanged.dispose();
      tabWatch.dispose();
      await this.closeTabsOf(replayUri);
      this.content.forget(replayUri);
      if (realEditor) for (const d of [this.deco.typed, ...this.deco.fades]) realEditor.setDecorations(d, []);
    }
  }

  private async settle(realDoc: vscode.TextDocument, item: Pending, token: Token): Promise<boolean> {
    const giveUp = Date.now() + 10000;
    let deadline = Date.now() + 2000;
    while (!token.cancelled) {
      if (this.takeNewer(item)) deadline = Math.min(giveUp, Date.now() + 2000);
      const left = deadline - Date.now();
      if (await waitForText(realDoc, item.newText, Math.max(0, Math.min(left, 250)), token)) return true;
      if (left <= 0) return false;
    }
    return false;
  }

  private takeNewer(item: Pending): boolean {
    const i = this.queue.findIndex((p) => p.key === item.key && p.oldText === item.newText);
    if (i < 0) return false;
    item.newText = this.queue[i].newText;
    this.queue.splice(i, 1);
    this.updateStatus();
    return true;
  }

  private async runFrames(
    editor: vscode.TextEditor,
    replayUri: vscode.Uri,
    item: Pending,
    segs: Segment[],
    token: Token,
  ): Promise<Frame | undefined> {
    const doc = editor.document;
    const stopped = () => token.cancelled || doc.isClosed;
    let shown = item.oldText;
    let revealed: vscode.Position | undefined;
    let last: Frame | undefined;
    const started = Date.now();
    let due = started;
    let frames = 0;
    let drawn = 0;
    let updates = 0;
    let updateMs = 0;

    for (const frame of buildFrames(item.oldText, item.newText, segs, this.pace(item.newText))) {
      if (stopped()) return undefined;
      frames++;
      if (frame.delayMs > 0 && Date.now() >= due + frame.delayMs) {
        due += frame.delayMs;
        continue;
      }
      drawn++;
      if (frame.text !== shown) {
        this.content.set(replayUri, frame.text);
        const sent = Date.now();
        await waitForText(doc, frame.text, FRAME_WAIT_MS, token);
        updates++;
        updateMs += Date.now() - sent;
        shown = frame.text;
        if (stopped()) return undefined;
      }

      const index = new LineIndex(frame.text);
      const pos = (offset: number) => {
        const p = index.position(offset);
        return new vscode.Position(p.line, p.character);
      };
      const range = ([a, b]: [number, number]) => new vscode.Range(pos(a), pos(b));

      editor.setDecorations(this.deco.typed, frame.typed.map(range));
      editor.setDecorations(this.deco.doomed, frame.doomed ? [range(frame.doomed)] : []);
      const caret = frame.caret !== undefined ? pos(frame.caret) : undefined;
      editor.setDecorations(this.deco.caret, caret && caret.character > 0 ? [new vscode.Range(caret.translate(0, -1), caret)] : []);
      let block: LineBlock | undefined;
      let revealFrom: vscode.Position | undefined;
      const erased = frame.erasedLines;
      const life = this.effects.burstLifeMs('erase');
      if (erased && frame.doomed && life > 0) {
        const start = pos(erased.at);
        const prefix = frame.text.slice(erased.at - start.character, erased.at);
        const lines = erased.text.split('\n');
        const count = erased.text.endsWith('\n') ? lines.length - 1 : lines.length;
        const view = editor.visibleRanges[0];
        const room = view ? view.end.line - view.start.line - 3 : Number.MAX_SAFE_INTEGER;
        const anchor = this.settings.effects.follow && caret
          ? caret
          : new vscode.Position(stableLineAbove(pos(frame.doomed[0]).line, start.line, count / frame.delayMs, life, room), 0);
        block = {
          anchor,
          top: start.line,
          rows: lines.map((text, i) => (i === 0 ? { text: prefix + text, from: prefix.length } : { text, from: 0 })),
        };
        revealFrom = anchor;
      }
      if (caret) this.effects.frame(editor, frame.doomed ? caret : frame.spark !== undefined ? pos(frame.spark) : undefined, frame.doomed ? pos(frame.doomed[0]) : undefined, block, caret);

      const focus = pos(frame.focus);
      if (this.settings.moveCursor) {
        const at = caret ?? focus;
        const sel = editor.selection;
        if (!sel.isEmpty || !sel.active.isEqual(at)) editor.selection = new vscode.Selection(at, at);
      }
      if (!revealed?.isEqual(focus)) {
        revealed = focus;
        editor.revealRange(new vscode.Range(revealFrom ?? focus, focus), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      }

      last = frame;
      due += frame.delayMs;
      await token.pause(Math.max(0, due - Date.now()));
    }
    this.log.info(
      vscode.l10n.t(
        'Replay took {0} s (planned {1} s), {2} of {3} frames drawn, text updates took {4} ms on average: {5}',
        ((Date.now() - started) / 1000).toFixed(1),
        ((due - started) / 1000).toFixed(1),
        drawn,
        frames,
        updates > 0 ? Math.round(updateMs / updates) : 0,
        item.uri.fsPath,
      ),
    );
    return last;
  }

  private async fadeHighlight(editor: vscode.TextEditor, text: string, typed: Array<[number, number]>, token: Token): Promise<void> {
    if (typed.length === 0) return;
    const index = new LineIndex(text);
    const ranges = typed.map(([a, b]) => {
      const s = index.position(a);
      const e = index.position(b);
      return new vscode.Range(s.line, s.character, e.line, e.character);
    });
    editor.setDecorations(this.deco.typed, ranges);
    await token.pause(HOLD_MS / this.playingSpeed);
    editor.setDecorations(this.deco.typed, []);
    for (const fade of this.deco.fades) {
      if (token.cancelled || token.stale || editor.document.isClosed) return;
      editor.setDecorations(fade, ranges);
      await token.pause(FADE_STEP_MS / this.playingSpeed);
      editor.setDecorations(fade, []);
    }
  }

  private scheduleMonitorUpdate(): void {
    if (this.monitorTimer) return;
    this.monitorTimer = setTimeout(() => {
      this.monitorTimer = undefined;
      this.updateMonitor();
    }, 200);
  }

  private updateMonitor(): void {
    const tip = new vscode.MarkdownString();
    tip.appendMarkdown('**').appendText(this.enabled ? vscode.l10n.t('Edit Replay is on') : vscode.l10n.t('Edit Replay is off')).appendMarkdown('**\n\n');
    const lines = [
      vscode.l10n.t('Watched files: {0} / {1}', countLabel(this.cache.size), countLabel(this.settings.maxFiles)),
      vscode.l10n.t('Compressed snapshot data: {0}', snapshotSize(this.cache.byteSize())),
      vscode.l10n.t('Allocated snapshot buffers: {0}', snapshotSize(this.cache.allocatedByteSize())),
      vscode.l10n.t('Watched folders: {0}', countLabel(this.roots.length)),
    ];
    if (this.preloading) lines.push(vscode.l10n.t('Building the file snapshot…'));
    else if (this.lastScanMs !== undefined) lines.push(vscode.l10n.t('Last scan: {0} ms', countLabel(this.lastScanMs)));
    if (this.current) lines.push(vscode.l10n.t('Replaying: {0}', vscode.workspace.asRelativePath(this.current.item.uri)));
    if (this.queue.length) lines.push(vscode.l10n.t('{0} queued', countLabel(this.queue.length)));
    for (const line of lines) tip.appendText(line).appendMarkdown('  \n');
    tip.isTrusted = { enabledCommands: [SHOW_WATCHED] };
    tip.appendMarkdown(`\n[${vscode.l10n.t('Show Watched Files')}](command:${SHOW_WATCHED})\n\n`);
    tip.appendText(this.enabled ? vscode.l10n.t('Click or press Ctrl+Alt+R to turn it off') : vscode.l10n.t('Click or press Ctrl+Alt+R to turn it on'));
    this.mainItem.tooltip = tip;
    this.refreshWatchedFiles();
  }

  private showWatchedFiles(query: string): void {
    if (this.watchedPick) {
      if (query) this.watchedPick.value = query.replace(/\\/g, '/');
      this.watchedPick.show();
      return;
    }
    const pick = vscode.window.createQuickPick<WatchedFile>();
    this.watchedPick = pick;
    this.displayedRevision = -1;
    pick.matchOnDescription = true;
    pick.keepScrollPosition = true;
    pick.value = query.replace(/\\/g, '/');
    pick.onDidChangeValue((value) => {
      if (value.includes('\\')) pick.value = value.replace(/\\/g, '/');
      if (this.pathSearch !== pick.value.includes('/')) this.refreshWatchedFiles();
    });
    pick.onDidAccept(async () => {
      const file = pick.selectedItems[0];
      if (!file) return;
      if (!this.cache.has(pathKey(file.filePath))) {
        this.refreshWatchedFiles();
        return;
      }
      pick.hide();
      try {
        await vscode.window.showTextDocument(vscode.Uri.file(file.filePath), { preview: true });
      } catch {
        void vscode.window.showWarningMessage(vscode.l10n.t('Could not open watched file: {0}', file.filePath));
      }
    });
    pick.onDidHide(() => {
      if (this.watchedPick === pick) this.watchedPick = undefined;
      pick.dispose();
    });
    this.refreshWatchedFiles();
    pick.show();
  }

  private refreshWatchedFiles(): void {
    const pick = this.watchedPick;
    if (!pick) return;
    pick.busy = this.preloading;
    // Wait for one complete list instead of sorting and transferring every
    // partial snapshot while a large project loads.
    if (this.preloading) {
      pick.title = vscode.l10n.t('Building the file snapshot…');
      if (pick.items.length) pick.items = [];
      this.displayedRevision = -1;
      return;
    }
    const pathSearch = pick.value.includes('/');
    if (this.displayedRevision === this.cache.pathRevision && this.pathSearch === pathSearch) return;
    this.pathSearch = pathSearch;
    this.displayedRevision = this.cache.pathRevision;
    pick.title = vscode.l10n.t('Watched files ({0})', countLabel(this.cache.size));
    pick.placeholder = this.cache.size
      ? vscode.l10n.t('Search by file name or path. Press Enter to open.')
      : vscode.l10n.t('No files in the snapshot. Check your watched folders and filters.');
    const active = pick.activeItems[0]?.filePath;
    const items = watchedFiles(this.cache.paths(), (p) => vscode.workspace.asRelativePath(p, true), pathSearch);
    pick.items = items;
    const keep = active && items.find((item) => item.filePath === active);
    if (keep) pick.activeItems = [keep];
  }

  private updateStatus(): void {
    const main = this.mainItem;
    if (this.enabled) {
      main.text = `${this.preloading ? '$(sync~spin)' : '$(eye)'} ${vscode.l10n.t('Edit Replay')}`;
    } else {
      main.text = `$(eye-closed) ${vscode.l10n.t('Edit Replay off')}`;
    }
    this.scheduleMonitorUpdate();
    main.show();

    const q = this.queueItem;
    const waiting = this.queue.length;
    if (this.current) this.skipItem.show();
    else this.skipItem.hide();
    if (this.current) {
      q.text = waiting > 0
        ? `$(play) ${vscode.l10n.t('Replaying · {0} queued', waiting)}`
        : `$(play) ${vscode.l10n.t('Replaying')}`;
      const lines: string[] = [];
      lines.push(vscode.l10n.t('Replaying: {0}', vscode.workspace.asRelativePath(this.current.item.uri)));
      if (this.playingSpeed > 1) lines.push(vscode.l10n.t('Catching up: {0}x faster', Math.round(this.playingSpeed * 10) / 10));
      lines.push(...this.queueLines());
      lines.push(vscode.l10n.t('Click to open the queue'));
      q.tooltip = lines.join('\n');
      q.command = `${SECTION}.showQueue`;
      q.show();
    } else if (this.enabled && waiting > 0) {
      q.text = `$(play) ${vscode.l10n.t('{0} queued', waiting)}`;
      q.tooltip = [...this.queueLines(), vscode.l10n.t('Plays when you stop typing. Click to open the queue')].join('\n');
      q.command = `${SECTION}.showQueue`;
      q.show();
    } else {
      q.hide();
      this.dropped = 0;
    }
    this.refreshQueuePick();
  }

  private queueLines(): string[] {
    const lines: string[] = [];
    if (this.queue.length > 0) {
      lines.push(vscode.l10n.t('{0} queued:', this.queue.length));
      const { shown, more } = previewList(this.queue, QUEUE_TOOLTIP_MAX);
      lines.push(...shown.map((p, i) => `${i + 1}. ${vscode.workspace.asRelativePath(p.uri)}`));
      if (more > 0) lines.push(vscode.l10n.t('…and {0} more', more));
    }
    if (this.dropped > 0) lines.push(vscode.l10n.t('Queue full: skipped the {0} oldest (editReplay.maxQueue)', this.dropped));
    return lines;
  }

  private showQueue(): void {
    if (this.queuePick) {
      this.queuePick.show();
      return;
    }
    const pick = vscode.window.createQuickPick<QueuePickItem>();
    pick.title = vscode.l10n.t('Edit Replay queue');
    pick.placeholder = vscode.l10n.t('Skip the current replay or pick a queued file to play next');
    pick.matchOnDescription = true;
    this.queuePick = pick;
    pick.onDidAccept(() => {
      const item = pick.selectedItems[0];
      pick.hide();
      if (item) this.runQueueAction(item);
    });
    pick.onDidTriggerItemButton((e) => {
      const item = e.item;
      if (item.action === 'skipCurrent') this.runQueueAction(item);
      else if (item.pending && item.pending === this.current?.item) this.skipCurrent();
      else if (item.pending && this.queue.includes(item.pending)) this.removeQueued(item.pending.key);
    });
    pick.onDidHide(() => {
      pick.dispose();
      if (this.queuePick === pick) this.queuePick = undefined;
    });
    this.refreshQueuePick();
    pick.show();
  }

  private refreshQueuePick(): void {
    const pick = this.queuePick;
    if (!pick) return;
    const id = (i: QueuePickItem) => i.key ?? i.action;
    const activeId = pick.activeItems[0] ? id(pick.activeItems[0]) : undefined;
    const separator = (label: string): QueuePickItem => ({ label, kind: vscode.QuickPickItemKind.Separator });
    const items: QueuePickItem[] = [];
    if (!this.current && this.queue.length > 0) items.push({ label: `$(play) ${vscode.l10n.t('Play now')}`, action: 'playNow' });
    if (this.current) {
      const skip = vscode.l10n.t('Skip current replay');
      items.push({
        label: `$(play) ${vscode.l10n.t('Replaying: {0}', vscode.workspace.asRelativePath(this.current.item.uri))}`,
        description: skip, action: 'skipCurrent', token: this.current,
        buttons: [{ iconPath: new vscode.ThemeIcon('debug-step-over'), tooltip: skip }],
      });
      const key = this.current.item.key;
      if (this.queue.some((p) => p.key === key)) {
        items.push({ label: `$(close-all) ${vscode.l10n.t('Skip current replay and remove queued edits for this file')}`, action: 'skipFile', token: this.current });
      }
    }
    if (this.queue.length > 0) {
      items.push(separator(vscode.l10n.t('{0} queued', this.queue.length)));
      const remove: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('close'), tooltip: vscode.l10n.t('Remove from the queue') };
      this.queue.forEach((p, i) => {
        const rel = vscode.workspace.asRelativePath(p.uri);
        const cut = Math.max(rel.lastIndexOf('/'), rel.lastIndexOf('\\'));
        items.push({
          label: `${i + 1}. ${rel.slice(cut + 1)}`,
          description: cut >= 0 ? rel.slice(0, cut) : undefined,
          action: 'next',
          key: p.key,
          pending: p,
          buttons: [remove],
        });
      });
    }
    if (!items.some((i) => i.action) && !this.current) {
      pick.hide();
      return;
    }
    items.push(separator(''));
    if (this.queue.length > 0) items.push({ label: `$(clear-all) ${vscode.l10n.t('Clear the queue')}`, action: 'clear' });
    if (this.current) items.push({ label: `$(debug-stop) ${vscode.l10n.t('Stop the replay and clear the queue')}`, action: 'stop' });
    pick.items = items;
    const keep = activeId === undefined ? undefined : items.find((i) => i.action && id(i) === activeId);
    if (keep) pick.activeItems = [keep];
  }

  private runQueueAction(item: QueuePickItem): void {
    if (item.token && item.token !== this.current) return;
    if (item.action === 'playNow') this.playNow();
    else if (item.action === 'skipCurrent' || item.action === 'skipFile') this.skipCurrent(item.action === 'skipFile');
    else if (item.action === 'next' && item.key) this.playNext(item.key);
    else if (item.action === 'clear') this.clearQueue();
    else if (item.action === 'stop') this.skip();
  }
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(new Replayer(context));
}

export function deactivate(): void {}
