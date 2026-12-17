import { promises as fs } from 'fs';
import * as path from 'path';

export const MAX_IMAGE_BYTES = 1024 * 1024;
const FETCH_TIMEOUT_MS = 10000;

const MIME: Record<string, string> = {
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.apng': 'image/apng',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

export function imageCandidates(entry: string, bases: readonly string[], home: string): string[] {
  const e = entry.trim();
  if (e === '~' || e.startsWith('~/') || e.startsWith('~\\')) return [path.join(home, e.slice(1))];
  if (path.isAbsolute(e)) return [e];
  return bases.map((b) => path.resolve(b, e));
}

function tooLarge(): Error {
  return new Error(`larger than ${MAX_IMAGE_BYTES / 1024} KB`);
}

export async function loadImage(entry: string, bases: readonly string[], home: string): Promise<string> {
  const e = entry.trim();
  if (e.startsWith('data:image/')) {
    if (e.length > (MAX_IMAGE_BYTES * 4) / 3 + 100) throw tooLarge();
    return e;
  }
  if (e.startsWith('https://')) return fetchImage(e);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(e)) throw new Error('only https URLs are supported');
  const ext = path.extname(e).toLowerCase();
  const mime = MIME[ext];
  if (!mime) throw new Error(`unsupported image type: ${ext || '(none)'}`);
  for (const file of imageCandidates(e, bases, home)) {
    const st = await fs.stat(file).catch(() => undefined);
    if (!st?.isFile()) continue;
    if (st.size > MAX_IMAGE_BYTES) throw tooLarge();
    return `data:${mime};base64,${(await fs.readFile(file)).toString('base64')}`;
  }
  throw new Error('file not found');
}

async function fetchImage(url: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES) throw tooLarge();
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const mime = type.startsWith('image/') ? type : MIME[path.extname(new URL(url).pathname).toLowerCase()];
    if (!mime) throw new Error('not an image');
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > MAX_IMAGE_BYTES) throw tooLarge();
    return `data:${mime};base64,${data.toString('base64')}`;
  } finally {
    clearTimeout(timer);
  }
}
