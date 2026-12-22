export type SkipReason = 'sourceControl' | 'bulk';

export interface SourceControlMarker {
  dir: string;
  patterns: string[];
}

export const SOURCE_CONTROL_MARKERS: readonly SourceControlMarker[] = [
  { dir: '.git', patterns: ['{HEAD,ORIG_HEAD}'] },
  { dir: '.svn', patterns: ['pristine/**'] },
  { dir: '.hg', patterns: ['{updatestate,rebasestate,histedit-state,shelvedstate}', 'merge/**'] },
  { dir: '.plastic', patterns: ['plastic.wktree'] },
];

export function isReadOnlyMode(mode: number): boolean {
  return (mode & 0o222) === 0;
}

export interface FilterOptions {
  windowMs: number;
  skipSourceControl: boolean;
  bulkThreshold: number;
}

interface FileEvent {
  key: string;
  at: number;
}

function lowerBound<T>(items: readonly T[], value: number, at: (item: T) => number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (at(items[mid]) < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export class ChangeLog {
  private files: FileEvent[] = [];
  private vcs: number[] = [];

  constructor(private readonly keepMs = 60000) {}

  recordFile(key: string, at: number): void {
    this.files.push({ key, at });
    this.prune(at);
  }

  recordSourceControl(at: number): void {
    this.vcs.push(at);
    this.prune(at);
  }

  sourceControlBetween(from: number, to: number): boolean {
    const i = lowerBound(this.vcs, from, (t) => t);
    return i < this.vcs.length && this.vcs[i] <= to;
  }

  filesBetween(from: number, to: number, enough = Infinity): number {
    const keys = new Set<string>();
    for (let i = lowerBound(this.files, from, (e) => e.at); i < this.files.length && this.files[i].at <= to; i++) {
      keys.add(this.files[i].key);
      if (keys.size >= enough) break;
    }
    return keys.size;
  }

  skipReason(at: number, options: FilterOptions): SkipReason | undefined {
    const from = at - options.windowMs;
    const to = at + options.windowMs;
    if (options.skipSourceControl && this.sourceControlBetween(from, to)) return 'sourceControl';
    if (options.bulkThreshold > 0 && this.filesBetween(from, to, options.bulkThreshold) >= options.bulkThreshold) return 'bulk';
    return undefined;
  }

  private prune(now: number): void {
    const cutoff = now - this.keepMs;
    const f = lowerBound(this.files, cutoff, (e) => e.at);
    if (f > 0) this.files.splice(0, f);
    const v = lowerBound(this.vcs, cutoff, (t) => t);
    if (v > 0) this.vcs.splice(0, v);
  }
}
