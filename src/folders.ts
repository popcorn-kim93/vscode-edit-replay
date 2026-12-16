import * as path from 'path';

export function pathKey(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

export function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export function resolveExtraFolders(entries: readonly string[], bases: readonly string[], home: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (p: string) => {
    const resolved = path.resolve(p);
    const key = pathKey(resolved);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(resolved);
  };
  for (const raw of entries) {
    const entry = raw.trim();
    if (!entry) continue;
    const expanded = entry === '~' || /^~[\\/]/.test(entry) ? path.join(home, entry.slice(1)) : entry;
    if (path.isAbsolute(expanded)) add(expanded);
    else for (const base of bases) add(path.resolve(base, expanded));
  }
  return out;
}

export function excludedByFolder(filePath: string, roots: readonly string[], names: ReadonlySet<string>): boolean {
  let root: string | undefined;
  for (const r of roots) if (isInside(filePath, r) && (root === undefined || r.length > root.length)) root = r;
  const rel = root === undefined ? filePath : path.relative(root, filePath);
  return rel.split(/[\\/]/).some((seg) => names.has(seg.toLowerCase()));
}
