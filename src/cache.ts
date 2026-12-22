import { deflateRawSync, inflateRawSync } from 'zlib';

export function newest<T extends { mtime: number }>(items: readonly T[], limit: number): T[] {
  return items.length <= limit ? items.slice() : items.slice().sort((a, b) => b.mtime - a.mtime).slice(0, limit);
}

export class TextCache {
  private entries = new Map<string, Buffer>();
  capacity = Infinity;

  get size(): number {
    return this.entries.size;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string): string | undefined {
    const packed = this.entries.get(key);
    return packed === undefined ? undefined : inflateRawSync(packed).toString('utf8');
  }

  set(key: string, text: string): string[] {
    this.entries.delete(key);
    this.entries.set(key, deflateRawSync(Buffer.from(text, 'utf8'), { level: 1 }));
    const evicted: string[] = [];
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
      evicted.push(oldest);
    }
    return evicted;
  }

  touch(key: string): void {
    const packed = this.entries.get(key);
    if (packed === undefined) return;
    this.entries.delete(key);
    this.entries.set(key, packed);
  }

  reorder(oldestFirst: readonly string[]): void {
    const next = new Map<string, Buffer>();
    for (const key of oldestFirst) {
      const packed = this.entries.get(key);
      if (packed !== undefined) next.set(key, packed);
    }
    for (const [key, packed] of this.entries) if (!next.has(key)) next.set(key, packed);
    this.entries = next;
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  byteSize(): number {
    let total = 0;
    for (const packed of this.entries.values()) total += packed.length;
    return total;
  }
}
