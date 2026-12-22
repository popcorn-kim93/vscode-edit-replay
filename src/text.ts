import { normalizeEol } from './diffSegments';

export function previewList<T>(items: readonly T[], max: number): { shown: T[]; more: number } {
  return items.length <= max ? { shown: items.slice(), more: 0 } : { shown: items.slice(0, max), more: items.length - max };
}

export function finishText(text: string): string | undefined {
  if (text.includes('\0')) return undefined;
  return normalizeEol(text);
}

export function decodeKnown(bytes: Uint8Array): string | undefined | null {
  try {
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return finishText(new TextDecoder('utf-16le').decode(bytes.subarray(2)));
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return finishText(new TextDecoder('utf-16be').decode(bytes.subarray(2)));
    }
    const hasBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    const body = hasBom ? bytes.subarray(3) : bytes;
    if (body.includes(0)) return undefined;
    try {
      return finishText(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body));
    } catch {
      return null;
    }
  } catch {
    return undefined;
  }
}
