import type { FileEntry } from './fileSystem.ts';

export function validPath(path: string): boolean {
  return typeof path === 'string' && path.split('/').every(segment => segment && segment !== '.' && segment !== '..' && !segment.includes('\\') && ![...segment].some(char => char.charCodeAt(0) < 32));
}

export function resolveRelativePath(fromPath: string, href: string): { path: string; fragment?: string } | undefined {
  if (!href || href.startsWith('#') || href.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(href) || href.includes('\\') || href.includes('?')) return;
  const hash = href.indexOf('#');
  const rawPath = hash < 0 ? href : href.slice(0, hash);
  const fragment = hash < 0 ? undefined : href.slice(hash + 1);
  const parts = rawPath.startsWith('/') ? [] : fromPath.split('/').slice(0, -1);
  for (const encoded of rawPath.split('/')) {
    if (!encoded) continue;
    let segment: string;
    try { segment = decodeURIComponent(encoded); } catch { return; }
    if (segment.includes('/') || segment.includes('\\') || [...segment].some(char => char.charCodeAt(0) < 32)) return;
    if (segment === '.') continue;
    if (segment === '..') { if (!parts.length) return; parts.pop(); }
    else parts.push(segment);
  }
  const path = parts.join('/');
  return validPath(path) ? { path, fragment } : undefined;
}

// Only Markdown files already granted by the selected folder picker are link targets.
export function indexMarkdownFiles(entries: FileEntry[]): Map<string, FileEntry> {
  const byPath = new Map<string, FileEntry>();
  function visit(items: FileEntry[]) {
    for (const entry of items) {
      if (entry.kind === 'directory') visit(entry.children ?? []);
      else if (validPath(entry.path) && /\.(md|markdown)$/i.test(entry.path)) byPath.set(entry.path, entry);
    }
  }
  visit(entries);
  return byPath;
}

export function resolveLocalMarkdownLink(byPath: Map<string, FileEntry>, fromPath: string, href: string, rootPrefix = '') {
  // The fallback folder input includes the selected root name in webkitRelativePath.
  const prefix = rootPrefix ? rootPrefix + '/' : '';
  if (!fromPath.startsWith(prefix)) return;
  const result = resolveRelativePath(fromPath.slice(prefix.length), href);
  const file = result && byPath.get(prefix + result.path);
  return file ? { file, fragment: result.fragment } : undefined;
}
