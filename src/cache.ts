import { deflateRawSync, inflateRawSync } from 'zlib';

export class TextCache {
  private readonly entries = new Map<string, Buffer>();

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

  set(key: string, text: string): void {
    this.entries.set(key, deflateRawSync(Buffer.from(text, 'utf8'), { level: 1 }));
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
