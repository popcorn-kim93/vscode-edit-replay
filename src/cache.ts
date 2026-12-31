import { deflateRawSync, inflateRawSync } from 'zlib';

export function newest<T extends { mtime: number }>(items: readonly T[], limit: number): T[] {
  return items.length <= limit ? items.slice() : items.slice().sort((a, b) => b.mtime - a.mtime).slice(0, limit);
}

interface Snapshot {
  path: string;
  packed: Buffer;
}

function packSnapshot(text: string): Buffer {
  const compressed = deflateRawSync(text, { level: 1 });
  if (compressed.byteLength === compressed.buffer.byteLength) return compressed;
  // zlib can return a small view into a much larger chunk or shared pool.
  // Use unpooled storage and fill every byte before retaining it.
  const packed = Buffer.allocUnsafeSlow(compressed.byteLength);
  packed.set(compressed);
  return packed;
}

export class TextCache {
  private entries = new Map<string, Snapshot>();
  private compressedBytes = 0;
  private allocatedBytes = 0;
  private pathsVersion = 0;
  capacity = Infinity;

  get size(): number {
    return this.entries.size;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string): string | undefined {
    const packed = this.entries.get(key)?.packed;
    return packed === undefined ? undefined : inflateRawSync(packed).toString('utf8');
  }

  // A normalized lookup key can lose the original casing on Windows.
  *paths(): IterableIterator<string> {
    for (const entry of this.entries.values()) yield entry.path;
  }

  get pathRevision(): number {
    return this.pathsVersion;
  }

  set(key: string, text: string, filePath = key): string[] {
    const packed = packSnapshot(text);
    const before = this.entries.get(key);
    if (before?.path !== filePath) this.pathsVersion++;
    this.compressedBytes += packed.byteLength - (before?.packed.byteLength ?? 0);
    this.allocatedBytes += packed.buffer.byteLength - (before?.packed.buffer.byteLength ?? 0);
    this.entries.delete(key);
    this.entries.set(key, { path: filePath, packed });
    const evicted: string[] = [];
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value as string;
      this.delete(oldest);
      evicted.push(oldest);
    }
    return evicted;
  }

  touch(key: string, filePath?: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (filePath !== undefined && entry.path !== filePath) {
      entry.path = filePath;
      this.pathsVersion++;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  reorder(oldestFirst: readonly string[]): void {
    const next = new Map<string, Snapshot>();
    for (const key of oldestFirst) {
      const entry = this.entries.get(key);
      if (entry) next.set(key, entry);
    }
    for (const [key, entry] of this.entries) if (!next.has(key)) next.set(key, entry);
    this.entries = next;
  }

  delete(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.compressedBytes -= entry.packed.byteLength;
    this.allocatedBytes -= entry.packed.buffer.byteLength;
    this.pathsVersion++;
    this.entries.delete(key);
  }

  clear(): void {
    if (this.entries.size) this.pathsVersion++;
    this.compressedBytes = 0;
    this.allocatedBytes = 0;
    this.entries.clear();
  }

  byteSize(): number {
    return this.compressedBytes;
  }

  // Each snapshot owns its backing store. This excludes paths, queue and process overhead.
  allocatedByteSize(): number {
    return this.allocatedBytes;
  }
}
