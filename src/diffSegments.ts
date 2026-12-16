import { diffLines, diffWordsWithSpace, type ChangeObject } from 'diff';

export type Segment =
  | { kind: 'ins'; start: number; end: number }
  | { kind: 'del'; at: number; text: string };

const LINE_EDIT_LIMIT = 4000;
const LINE_DIFF_TIMEOUT_MS = 200;
const REFINE_CHAR_LIMIT = 6000;
const REFINE_EDIT_LIMIT = 300;
const REFINE_MAX_PIECES = 24;
const REFINE_MIN_COMMON_RATIO = 0.3;

export function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

function replaceAll(oldText: string, newText: string): Segment[] {
  const segs: Segment[] = [];
  if (oldText.length > 0) segs.push({ kind: 'del', at: 0, text: oldText });
  if (newText.length > 0) segs.push({ kind: 'ins', start: 0, end: newText.length });
  return segs;
}

export function computeSegments(oldText: string, newText: string): Segment[] {
  if (oldText === newText) return [];
  if (oldText.length === 0 || newText.length === 0) return replaceAll(oldText, newText);

  const lines = diffLines(oldText, newText, { maxEditLength: LINE_EDIT_LIMIT, timeout: LINE_DIFF_TIMEOUT_MS });
  if (!lines) return replaceAll(oldText, newText);

  const parts: ChangeObject<string>[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i];
    const next = lines[i + 1];
    if (cur.removed && next?.added) {
      const refined = refine(cur.value, next.value);
      if (refined) {
        parts.push(...refined);
        i++;
        continue;
      }
    }
    parts.push(cur);
  }

  const segs: Segment[] = [];
  let off = 0;
  for (const p of parts) {
    const last = segs[segs.length - 1];
    if (p.added) {
      if (last?.kind === 'ins' && last.end === off) last.end += p.value.length;
      else segs.push({ kind: 'ins', start: off, end: off + p.value.length });
      off += p.value.length;
    } else if (p.removed) {
      if (last?.kind === 'del' && last.at === off) last.text += p.value;
      else segs.push({ kind: 'del', at: off, text: p.value });
    } else {
      off += p.value.length;
    }
  }
  return segs;
}

function refine(removed: string, added: string): ChangeObject<string>[] | undefined {
  if (removed.length + added.length > REFINE_CHAR_LIMIT) return undefined;
  const words = diffWordsWithSpace(removed, added, { maxEditLength: REFINE_EDIT_LIMIT });
  if (!words) return undefined;

  let pieces = 0;
  let common = 0;
  for (const w of words) {
    if (w.added || w.removed) pieces++;
    else common += countNonSpace(w.value, 0, w.value.length);
  }
  if (pieces > REFINE_MAX_PIECES) return undefined;

  const longest = Math.max(countNonSpace(removed, 0, removed.length), countNonSpace(added, 0, added.length));
  if (longest > 0 && common / longest < REFINE_MIN_COMMON_RATIO) return undefined;
  return words;
}

export function isSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10;
}

export function countNonSpace(text: string, start: number, end: number): number {
  let n = 0;
  for (let i = start; i < end; i++) if (!isSpace(text.charCodeAt(i))) n++;
  return n;
}

export class LineIndex {
  private readonly starts: number[] = [0];

  constructor(text: string) {
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) this.starts.push(i + 1);
    }
  }

  position(offset: number): { line: number; character: number } {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo, character: offset - this.starts[lo] };
  }
}
