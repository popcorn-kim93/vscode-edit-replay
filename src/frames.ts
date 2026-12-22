import { countNonSpace, isSpace, type Segment } from './diffSegments';

export interface Frame {
  text: string;
  typed: Array<[number, number]>;
  doomed?: [number, number];
  caret?: number;
  focus: number;
  delayMs: number;
  spark?: number;
  erasedLines?: ErasedLines;
}

export interface ErasedLines {
  at: number;
  text: string;
}

export interface Pace {
  charsPerSecond: number;
  deleteLinesPerSecond: number;
  maxDurationMs: number;
  minFrameMs: number;
  speed?: number;
}

export interface CatchUpStage {
  seconds: number;
  speed: number;
}

export function catchUpSpeed(behindSeconds: number, stages: CatchUpStage[]): number {
  let speed = 1;
  for (const s of stages) if (s.seconds > 0 && behindSeconds >= s.seconds && s.speed > speed) speed = s.speed;
  return speed;
}

const DELETE_HIGHLIGHT_MS = 600;
const BACKSPACE_SPEEDUP = 2;

export function oldestSince(first: number, rest: readonly { since: number }[]): number {
  let oldest = first;
  for (const p of rest) if (p.since < oldest) oldest = p.since;
  return oldest;
}

export function dropLastLine(text: string): string {
  if (text.length <= 1) return '';
  const cut = text.lastIndexOf('\n', text.length - 2);
  return cut < 0 ? '' : text.slice(0, cut + 1);
}

function lineSteps(text: string): number {
  let newlines = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) newlines++;
  return text.endsWith('\n') ? newlines : newlines + 1;
}

export function estimateMs(newText: string, segs: Segment[], pace: Pace): number {
  let ms = 0;
  for (const s of segs) {
    if (s.kind === 'ins') {
      ms += (countNonSpace(newText, s.start, s.end) / pace.charsPerSecond) * 1000;
    } else {
      ms += DELETE_HIGHLIGHT_MS;
      ms += s.text.includes('\n')
        ? (lineSteps(s.text) / pace.deleteLinesPerSecond) * 1000
        : (s.text.length / (pace.charsPerSecond * BACKSPACE_SPEEDUP)) * 1000;
    }
  }
  return ms;
}

export function* buildFrames(oldText: string, newText: string, segs: Segment[], pace: Pace): Generator<Frame> {
  const scale = (pace.maxDurationMs > 0 ? Math.max(1, estimateMs(newText, segs, pace) / pace.maxDurationMs) : 1) * (pace.speed ?? 1);
  const cps = pace.charsPerSecond * scale;
  const lps = pace.deleteLinesPerSecond * scale;
  const highlightMs = DELETE_HIGHLIGHT_MS / scale;

  let h = 0;
  let tail = oldText;
  let focus = 0;
  const typed: Array<[number, number]> = [];
  const head = () => newText.slice(0, h);
  const advance = (x: number) => {
    tail = tail.slice(x - h);
    h = x;
  };

  for (const seg of segs) {
    if (seg.kind === 'del') {
      advance(seg.at);
      const after = tail.slice(seg.text.length);
      let remaining = seg.text;
      const frame = (delayMs: number, erasing: boolean): Frame => {
        focus = erasing ? h + remaining.length : h;
        return {
          text: head() + remaining + after,
          typed: typed.slice(),
          doomed: [h, h + remaining.length],
          caret: erasing ? h + remaining.length : undefined,
          focus,
          delayMs,
        };
      };

      yield frame(highlightMs, false);
      if (seg.text.includes('\n')) {
        const n = Math.max(1, Math.ceil((lps * pace.minFrameMs) / 1000));
        const delay = (n * 1000) / lps;
        while (remaining.length > 0) {
          const before = remaining;
          for (let k = 0; k < n && remaining.length > 0; k++) remaining = dropLastLine(remaining);
          yield { ...frame(delay, true), erasedLines: { at: h + remaining.length, text: before.slice(remaining.length) } };
        }
      } else {
        const rate = cps * BACKSPACE_SPEEDUP;
        const n = Math.max(1, Math.ceil((rate * pace.minFrameMs) / 1000));
        const delay = (n * 1000) / rate;
        while (remaining.length > 0) {
          remaining = remaining.slice(0, Math.max(0, remaining.length - n));
          yield frame(delay, true);
        }
      }
      tail = after;
      continue;
    }

    advance(seg.start);
    const n = Math.max(1, Math.ceil((cps * pace.minFrameMs) / 1000));
    const delay = (n * 1000) / cps;
    while (h < seg.end) {
      let spark: number | undefined;
      let budget = n;
      while (h < seg.end && budget > 0) {
        if (!isSpace(newText.charCodeAt(h))) {
          budget--;
          spark = h + 1;
        }
        h++;
      }
      while (h < seg.end && isSpace(newText.charCodeAt(h))) h++;
      focus = h;
      yield { text: head() + tail, typed: [...typed, [seg.start, h]], caret: h, focus, delayMs: delay, ...(spark !== undefined && { spark }) };
    }
    typed.push([seg.start, seg.end]);
  }

  advance(newText.length);
  yield { text: head() + tail, typed: typed.slice(), focus, delayMs: 0 };
}
