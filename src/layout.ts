export interface Row {
  text: string;
  from: number;
}

export interface Extent {
  left: number;
  right: number;
  first: number;
  last: number;
}

function wide(c: number): boolean {
  return (
    (c >= 0x1100 && c <= 0x115f) ||
    (c >= 0x2e80 && c <= 0xa4cf) ||
    (c >= 0xac00 && c <= 0xd7a3) ||
    (c >= 0xd800 && c <= 0xdbff) ||
    (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0xfe30 && c <= 0xfe4f) ||
    (c >= 0xff00 && c <= 0xff60) ||
    (c >= 0xffe0 && c <= 0xffe6)
  );
}

const blank = (c: number) => c === 32 || c === 9 || c === 13;

export function visualColumn(text: string, index: number, tabSize: number): number {
  let col = 0;
  const end = Math.min(index, text.length);
  for (let i = 0; i < end; i++) {
    const c = text.charCodeAt(i);
    if (c === 9) col += tabSize - (col % tabSize);
    else if (c >= 0xdc00 && c <= 0xdfff) continue;
    else col += wide(c) ? 2 : 1;
  }
  return col + Math.max(0, index - text.length);
}

export function blockExtent(rows: readonly Row[], tabSize: number): Extent | undefined {
  let left = Infinity;
  let right = -Infinity;
  let first = -1;
  let last = -1;
  rows.forEach((row, i) => {
    let s = row.from;
    while (s < row.text.length && blank(row.text.charCodeAt(s))) s++;
    let e = row.text.length;
    while (e > s && blank(row.text.charCodeAt(e - 1))) e--;
    if (s >= e) return;
    left = Math.min(left, visualColumn(row.text, s, tabSize));
    right = Math.max(right, visualColumn(row.text, e, tabSize));
    if (first < 0) first = i;
    last = i;
  });
  return first < 0 ? undefined : { left, right, first, last };
}

export function stableLineAbove(segmentLine: number, top: number, linesPerMs: number, lifeMs: number, room: number): number {
  const keep = Math.min(Math.max(1, room), Math.ceil(linesPerMs * lifeMs) + 1);
  return Math.max(segmentLine, top - keep);
}
