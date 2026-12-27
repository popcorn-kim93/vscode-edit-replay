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

function relativeParts(filePath: string, roots: readonly string[]): string[] {
  let root: string | undefined;
  for (const r of roots) if (isInside(filePath, r) && (root === undefined || r.length > root.length)) root = r;
  const rel = root === undefined ? filePath : path.relative(root, filePath);
  return rel.split(/[\\/]/);
}

export interface FolderMatchers {
  names: Set<string>;
  paths: RegExp[];
  searchExclude?: string;
}

export function folderMatchers(entries: readonly string[]): FolderMatchers {
  const names = new Set<string>();
  const paths: RegExp[] = [];
  const simple: string[] = [];
  for (const raw of entries) {
    if (typeof raw !== 'string') continue;
    const entry = raw.trim().replace(/\\/g, '/');
    if (!entry || entry === '.' || entry === '..') continue;
    if (!entry.includes('/')) {
      names.add(entry.toLowerCase());
      // Only plain names can safely be pruned at every depth by findFiles.
      if (/^[\w.-]+$/.test(entry)) simple.push(entry);
      continue;
    }
    const parts = entry.split('/').filter((p) => p && p !== '.');
    if (!parts.length || parts.includes('..') || /^[a-z]:$/i.test(parts[0])) continue;
    try {
      paths.push(globToRegExp(parts.join('/') + '/**'));
    } catch {
      // Ignore malformed character classes as we do for excludeFiles.
    }
  }
  const group = simple.length > 1 ? '{' + simple.join(',') + '}' : simple[0];
  return { names, paths, searchExclude: group ? '**/' + group + '/**' : undefined };
}

export function excludedByFolder(filePath: string, roots: readonly string[], rules: FolderMatchers): boolean {
  const parts = relativeParts(filePath, roots);
  for (let i = 0; i < parts.length - 1; i++) {
    if (rules.names.has(parts[i].toLowerCase())) return true;
  }
  if (!rules.paths.length) return false;
  const rel = parts.join('/');
  return rules.paths.some((pattern) => pattern.test(rel));
}

export interface FileMatcher {
  re: RegExp;
  byName: boolean;
}

export function globToRegExp(glob: string): RegExp {
  let re = '';
  let depth = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if ((i === 0 || glob[i - 1] === '/') && glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      re += '(?:';
      depth++;
    } else if (c === '}' && depth > 0) {
      re += ')';
      depth--;
    } else if (c === ',' && depth > 0) re += '|';
    else if (c === '[' && glob.indexOf(']', i + 2) > 0) {
      const end = glob.indexOf(']', i + 2);
      const body = glob.slice(i + 1, end).replace(/\\/g, '\\\\');
      re += body.startsWith('!') ? `[^${body.slice(1)}]` : `[${body}]`;
      i = end;
    } else re += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  return new RegExp(`^${re}${')'.repeat(depth)}$`, 'i');
}

export function fileMatchers(patterns: readonly string[]): FileMatcher[] {
  const out: FileMatcher[] = [];
  for (const raw of patterns) {
    if (typeof raw !== 'string') continue;
    let p = raw.trim().replace(/\\/g, '/');
    if (p.startsWith('./')) p = p.slice(2);
    else if (p.startsWith('/')) p = p.slice(1);
    if (p.endsWith('/')) p += '**';
    if (!p) continue;
    try {
      out.push({ re: globToRegExp(p), byName: !p.includes('/') });
    } catch {
      continue;
    }
  }
  return out;
}

export function excludedByFile(filePath: string, roots: readonly string[], matchers: readonly FileMatcher[]): boolean {
  if (matchers.length === 0) return false;
  const parts = relativeParts(filePath, roots);
  const rel = parts.join('/');
  const name = parts[parts.length - 1];
  return matchers.some((m) => m.re.test(m.byName ? name : rel));
}
