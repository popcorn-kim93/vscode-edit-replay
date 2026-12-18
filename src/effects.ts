import * as vscode from 'vscode';
import * as os from 'os';
import { loadImage } from './images';
import { blockExtent, visualColumn, type Row } from './layout';
import { burstCss, burstSize, burstSvg, burstTuning, jitter, randomScale, restartable, svgDataUri, type BurstKind, type ColorMode, type Preset, type Shift, type Spread } from './particles';

export type CustomImages = Record<BurstKind, string[]>;

export interface EffectOptions {
  particles: Preset | 'custom' | 'off';
  color: ColorMode;
  customImages: CustomImages;
  size: number;
  frequency: number;
  count: number;
  durationMs: number;
  shake: boolean;
  shakeIntensity: number;
  finishBurst: boolean;
  follow: boolean;
  restart: boolean;
  offsetX: number;
  offsetY: number;
  randomOffset: number;
  randomSize: number;
}

export const DEFAULT_EFFECTS: EffectOptions = {
  particles: 'stars',
  color: 'preset',
  customImages: { type: [], erase: [], finish: [] },
  size: 1,
  frequency: 14,
  count: 9,
  durationMs: 700,
  shake: true,
  shakeIntensity: 2,
  finishBurst: true,
  follow: false,
  restart: false,
  offsetX: 0,
  offsetY: 0,
  randomOffset: 0,
  randomSize: 0,
};

interface Burst {
  type: vscode.TextEditorDecorationType;
  timer: NodeJS.Timeout;
  follows?: vscode.TextEditor;
}

export interface LineBlock {
  anchor: vscode.Position;
  top: number;
  rows: Row[];
}

const BURST_LINGER_MS = 100;
const SHAKE_GAP_MS = 90;
const SHAKE_MS = 45;
const SHAKE_DIRECTIONS: Array<[number, number]> = [
  [1, -1],
  [-1, 1],
  [1, 1],
  [-1, -1],
];

function lineHeight(editor: vscode.TextEditor): number {
  const c = vscode.workspace.getConfiguration('editor', editor.document);
  const fontSize = c.get<number>('fontSize', 14);
  const value = c.get<number>('lineHeight', 0);
  if (value <= 0) return Math.round(fontSize * (process.platform === 'darwin' ? 1.5 : 1.35));
  return value < 8 ? Math.round(fontSize * value) : value;
}

function charWidth(editor: vscode.TextEditor): number {
  const c = vscode.workspace.getConfiguration('editor', editor.document);
  return c.get<number>('fontSize', 14) * 0.58 + c.get<number>('letterSpacing', 0);
}

function tabSize(editor: vscode.TextEditor): number {
  const t = editor.options.tabSize;
  return typeof t === 'number' && t > 0 ? t : 4;
}

function column(editor: vscode.TextEditor, p: vscode.Position): number {
  return visualColumn(editor.document.lineAt(p.line).text, p.character, tabSize(editor));
}

export class Effects implements vscode.Disposable {
  private options: EffectOptions = DEFAULT_EFFECTS;
  private reduceMotion = false;
  private readonly bursts: Burst[] = [];
  private lastBurst = 0;
  private lastShake = 0;
  private shakeTypes: vscode.TextEditorDecorationType[] = [];
  private shakeTypesFor = 0;
  private shaken?: { editor: vscode.TextEditor; type: vscode.TextEditorDecorationType };
  private shakeTimer?: NodeJS.Timeout;
  private images: CustomImages = { type: [], erase: [], finish: [] };
  private imagesKey = '';
  private imagesGeneration = 0;
  private seq = 0;

  constructor(private readonly log: vscode.LogOutputChannel) {}

  configure(options: EffectOptions, reduceMotion: boolean): void {
    this.options = options;
    this.reduceMotion = reduceMotion;
    if (!options.shake || reduceMotion) this.unshake();
    const key = options.particles === 'custom' ? JSON.stringify(options.customImages) : '';
    if (key !== this.imagesKey) {
      this.imagesKey = key;
      void this.loadImages(options.particles === 'custom' ? options.customImages : DEFAULT_EFFECTS.customImages);
    }
  }

  frame(editor: vscode.TextEditor, at: vscode.Position | undefined, eraseAnchor?: vscode.Position, block?: LineBlock, point?: vscode.Position): void {
    if (this.reduceMotion) return;
    const now = Date.now();
    const follow = this.options.follow ? point : undefined;
    if (follow) this.track(editor, follow);
    if (this.options.particles !== 'off' && now - this.lastBurst >= 1000 / this.options.frequency) {
      if (block) {
        if (this.lineBurst(editor, block)) this.lastBurst = now;
      } else if (at && eraseAnchor) {
        this.lastBurst = now;
        if (follow) {
          this.burst(editor, follow, 'erase');
        } else {
          const shift = { px: (at.line - eraseAnchor.line) * lineHeight(editor), ch: column(editor, at) - column(editor, eraseAnchor) };
          this.burst(editor, eraseAnchor, 'erase', shift);
        }
      } else if (at) {
        this.lastBurst = now;
        this.burst(editor, follow ?? at, 'type');
      }
    }
    if (this.options.shake && now - this.lastShake >= SHAKE_GAP_MS) {
      this.lastShake = now;
      this.shake(editor);
    }
  }

  burstLifeMs(kind: BurstKind): number {
    if (this.reduceMotion || !this.hasPicture(kind)) return 0;
    return this.options.durationMs + BURST_LINGER_MS;
  }

  finish(editor: vscode.TextEditor, at: vscode.Position): void {
    if (this.reduceMotion || !this.options.finishBurst || !this.hasPicture('finish')) return;
    this.burst(editor, at, 'finish');
  }

  private track(editor: vscode.TextEditor, point: vscode.Position): void {
    const range = new vscode.Range(point, point);
    for (const b of this.bursts) if (b.follows === editor) editor.setDecorations(b.type, [range]);
  }

  private hasPicture(kind: BurstKind): boolean {
    const p = this.options.particles;
    return p !== 'off' && (p !== 'custom' || this.images[kind].length > 0);
  }

  stop(): void {
    this.unshake();
  }

  dispose(): void {
    this.imagesGeneration++;
    this.unshake();
    for (const b of this.bursts.splice(0)) {
      clearTimeout(b.timer);
      b.type.dispose();
    }
    for (const t of this.shakeTypes.splice(0)) t.dispose();
  }

  private async loadImages(sets: CustomImages): Promise<void> {
    const generation = ++this.imagesGeneration;
    this.images = { type: [], erase: [], finish: [] };
    const entries = [...new Set([...sets.type, ...sets.erase, ...sets.finish])];
    if (entries.length === 0) return;
    const bases = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
    const loaded = new Map<string, string>();
    for (const entry of entries) {
      try {
        loaded.set(entry, await loadImage(entry, bases, os.homedir()));
      } catch (err) {
        this.log.warn(vscode.l10n.t('Effect image skipped ({0}): {1}', err instanceof Error ? err.message : String(err), entry));
      }
    }
    if (generation !== this.imagesGeneration) return;
    const pick = (list: string[]) => list.flatMap((e) => loaded.get(e) ?? []);
    this.images = { type: pick(sets.type), erase: pick(sets.erase), finish: pick(sets.finish) };
    this.log.info(vscode.l10n.t('Effect images loaded: {0} of {1}', loaded.size, entries.length));
  }

  private lineBurst(editor: vscode.TextEditor, block: LineBlock): boolean {
    const ext = blockExtent(block.rows, tabSize(editor));
    if (!ext) return false;
    const lh = lineHeight(editor);
    const shift = {
      ch: (ext.left + ext.right) / 2 - column(editor, block.anchor),
      px: (block.top + (ext.first + ext.last) / 2 - block.anchor.line) * lh,
    };
    const spread = { w: (ext.right - ext.left) * charWidth(editor), h: (ext.last - ext.first) * lh };
    this.burst(editor, block.anchor, 'erase', shift, spread);
    return true;
  }

  private picture(kind: BurstKind, size: number, spread?: Spread): { uri: string; fit: 'exact' | 'contain' } | undefined {
    const p = this.options.particles;
    if (p === 'off') return undefined;
    if (p === 'custom') {
      const list = this.images[kind];
      if (list.length === 0) return undefined;
      return { uri: restartable(list[Math.floor(Math.random() * list.length)], ++this.seq), fit: 'contain' };
    }
    return { uri: svgDataUri(burstSvg(kind, p, { ...this.tuning(), size }, spread)), fit: 'exact' };
  }

  private tuning() {
    return { size: this.options.size, count: this.options.count, durationMs: this.options.durationMs };
  }

  private burst(editor: vscode.TextEditor, base: vscode.Position, kind: BurstKind, shift?: Shift, spread?: Spread): void {
    const o = this.options;
    const size = o.size * randomScale(o.randomSize);
    const picture = this.picture(kind, size, spread);
    if (!picture) return;
    const tuning = burstTuning(kind, this.tuning());
    const limit = this.options.restart ? 1 : Math.ceil((this.options.frequency * tuning.durationMs) / 1000) + 2;
    while (this.bursts.length >= limit) {
      const old = this.bursts.shift()!;
      clearTimeout(old.timer);
      old.type.dispose();
    }
    const { uri, fit } = picture;
    const { w, h } = burstSize(kind, size, spread);
    const placed: Shift = {
      px: (shift?.px ?? 0) + o.offsetY + jitter(o.randomOffset),
      ch: shift?.ch ?? 0,
      dx: o.offsetX + jitter(o.randomOffset),
    };
    const css = burstCss(uri, w, h, o.color, fit, placed);
    const follows = this.options.follow && kind !== 'finish';
    const afterChar = !follows && base.character > 0;
    const attachment = { contentText: '', textDecoration: css };
    const type = vscode.window.createTextEditorDecorationType({
      rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      ...(afterChar ? { after: attachment } : { before: attachment }),
    });
    const entry: Burst = {
      type,
      follows: follows ? editor : undefined,
      timer: setTimeout(() => {
        type.dispose();
        const i = this.bursts.indexOf(entry);
        if (i >= 0) this.bursts.splice(i, 1);
      }, tuning.durationMs + BURST_LINGER_MS),
    };
    this.bursts.push(entry);
    editor.setDecorations(type, [afterChar ? new vscode.Range(base.translate(0, -1), base) : new vscode.Range(base, base)]);
  }

  private shake(editor: vscode.TextEditor): void {
    const px = this.options.shakeIntensity;
    if (this.shakeTypesFor !== px) {
      this.unshake();
      for (const t of this.shakeTypes.splice(0)) t.dispose();
      this.shakeTypes = SHAKE_DIRECTIONS.map(([x, y]) =>
        vscode.window.createTextEditorDecorationType({
          opacity: `1;position:relative;left:${x * px}px;top:${(y * px) / 2}px`,
        }),
      );
      this.shakeTypesFor = px;
    }
    this.unshake();
    const type = this.shakeTypes[Math.floor(Math.random() * this.shakeTypes.length)];
    editor.setDecorations(type, [new vscode.Range(0, 0, editor.document.lineCount, 0)]);
    this.shaken = { editor, type };
    this.shakeTimer = setTimeout(() => this.unshake(), SHAKE_MS);
  }

  private unshake(): void {
    clearTimeout(this.shakeTimer);
    this.shakeTimer = undefined;
    if (this.shaken) this.shaken.editor.setDecorations(this.shaken.type, []);
    this.shaken = undefined;
  }
}
