import type { FileEntry } from '../utils/fileSystem';
import type { DocumentWorkspace } from './types';

const API_ORIGIN = 'https://api.github.com';
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TREE_ENTRIES = 20_000;
const MAX_CACHE_BYTES = 8 * MAX_FILE_BYTES;
const MAX_RESPONSE_BYTES = 12 * MAX_FILE_BYTES;

type RepoLocation = { owner: string; repo: string };
type Repository = { private: boolean; default_branch: string; full_name: string };
type Commit = { sha: string; commit: { tree: { sha: string } } };
type GitTreeEntry = { path: string; type: string; mode: string; sha: string; size?: number };
type GitTree = { tree: GitTreeEntry[]; truncated: boolean };
type GitBlob = { encoding: string; content: string; size: number };
export interface GitHubWorkspace extends DocumentWorkspace {
  ref: string;
  commit: string;
  repoUrl: string;
  getFileUrl(path: string): string;
}

const isSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);

export function parseRepositoryUrl(input: string): RepoLocation {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new Error('Enter a complete https://github.com/owner/repository URL.'); }
  if (url.origin !== 'https://github.com' || url.username || url.password || url.port || url.search || url.hash) {
    throw new Error('Only HTTPS GitHub repository root URLs are accepted.');
  }
  const match = /^\/([a-z0-9-]+)\/([a-z0-9_.-]+)\/?$/i.exec(url.pathname);
  if (!match || match[2] === '.' || match[2] === '..') {
    throw new Error('Enter a repository root URL; select a branch or tag separately.');
  }
  const repo = match[2].replace(/\.git$/i, '');
  if (!repo || repo === '.' || repo === '..') throw new Error('Invalid repository name.');
  return { owner: match[1], repo };
}

function validPath(path: string): boolean {
  return typeof path === 'string' && path.split('/').every(segment => segment && segment !== '.' && segment !== '..' && !segment.includes('\\') && ![...segment].some(char => char.charCodeAt(0) < 32));
}

export function isImportableMarkdown(entry: GitTreeEntry): boolean {
  // Restrict remote indexing to regular Markdown documents. Symlinks,
  // submodules, .git and hidden files are not document sources.
  return entry.type === 'blob' && ['100644', '100755'].includes(entry.mode)
    && validPath(entry.path)
    && !entry.path.split('/').some(segment => segment.startsWith('.'))
    && /\.(md|markdown)$/i.test(entry.path)
    && typeof entry.size === 'number' && entry.size >= 0 && entry.size <= MAX_FILE_BYTES
    && isSha(entry.sha);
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

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  // All endpoints are composed here; never fetch an input URL, redirect, or token.
  const res = await fetch(API_ORIGIN + path, {
    method: 'GET',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    headers: { Accept: 'application/vnd.github+json' },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    if (res.status === 404) throw new Error('Repository, branch or file not found. Private repositories are not supported.');
    if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) throw new Error('GitHub API rate limit reached. Please try again later.');
    throw new Error(`GitHub returned HTTP ${res.status}. Please try again later.`);
  }
  const length = Number(res.headers.get('content-length') || 0);
  if (length > MAX_RESPONSE_BYTES) throw new Error('GitHub response is too large.');
  const reader = res.body?.getReader();
  if (!reader) throw new Error('GitHub returned an empty response.');
  const decoder = new TextDecoder();
  let received = 0;
  let json = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      received += chunk.value.byteLength;
      if (received > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error('GitHub response is too large.'); }
      json += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(json + decoder.decode()) as T;
  } finally { reader.releaseLock(); }
}

export async function openPublicGitHubRepository(input: string, requestedRef = '', signal?: AbortSignal): Promise<GitHubWorkspace> {
  const { owner, repo } = parseRepositoryUrl(input);
  const prefix = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const metadata = await request<Repository>(prefix, signal);
  if (metadata.private !== false || typeof metadata.default_branch !== 'string') throw new Error('Only public GitHub repositories are supported.');
  const ref = requestedRef.trim() || metadata.default_branch;
  if (!ref || ref === '.' || ref === '..' || ref.length > 255 || [...ref].some(char => char.charCodeAt(0) < 32)) throw new Error('Invalid branch or tag.');
  const snapshot = await request<Commit>(`${prefix}/commits/${encodeURIComponent(ref)}`, signal);
  if (!isSha(snapshot.sha) || !isSha(snapshot.commit?.tree?.sha)) throw new Error('GitHub returned an invalid commit.');
  const tree = await request<GitTree>(`${prefix}/git/trees/${snapshot.commit.tree.sha}?recursive=1`, signal);
  if (tree.truncated || !Array.isArray(tree.tree) || tree.tree.length > MAX_TREE_ENTRIES) throw new Error('Repository is too large to browse safely. Open a smaller repository.');
  const cache = new Map<string, { text: string; bytes: number }>();
  let cacheBytes = 0;
  const inFlight = new Map<string, Promise<string>>();
  const byPath = new Map<string, FileEntry>();
  const entries: FileEntry[] = [];
  const folders = new Map<string, FileEntry>();

  async function readBlob(entry: GitTreeEntry): Promise<string> {
    const cached = cache.get(entry.sha);
    if (cached) { cache.delete(entry.sha); cache.set(entry.sha, cached); return cached.text; }
    const pending = inFlight.get(entry.sha);
    if (pending) return pending;
    const load = (async () => {
      const blob = await request<GitBlob>(`${prefix}/git/blobs/${entry.sha}`, signal);
      if (blob.encoding !== 'base64' || typeof blob.content !== 'string' || blob.size !== entry.size || blob.size > MAX_FILE_BYTES) throw new Error('Unsupported or oversized GitHub document.');
      const encoded = blob.content.replace(/\s/g, '');
      if (encoded.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw new Error('GitHub document exceeds the size limit.');
      const binary = atob(encoded);
      if (binary.length !== blob.size) throw new Error('Invalid GitHub document size.');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
      if (text.startsWith('version https://git-lfs.github.com/spec/v1')) throw new Error('Git LFS documents are not supported.');
      // Count worst-case UTF-16 storage and maintain a bounded LRU cache.
      const bytes = text.length * 2;
      while (cacheBytes + bytes > MAX_CACHE_BYTES && cache.size) {
        const oldest = cache.keys().next().value;
        cacheBytes -= cache.get(oldest).bytes;
        cache.delete(oldest);
      }
      cache.set(entry.sha, { text, bytes }); cacheBytes += bytes;
      return text;
    })();
    inFlight.set(entry.sha, load);
    try { return await load; } finally { inFlight.delete(entry.sha); }
  }

  for (const item of tree.tree.filter(isImportableMarkdown)) {
    const parts = item.path.split('/');
    let level = entries;
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join('/');
      let directory = folders.get(path);
      if (!directory) {
        directory = { name: parts[i], kind: 'directory', path, children: [] };
        folders.set(path, directory); level.push(directory);
      }
      level = directory.children!;
    }
    const file: FileEntry = { name: parts.at(-1)!, kind: 'file', path: item.path, remote: { readText: () => readBlob(item) } };
    byPath.set(item.path, file); level.push(file);
  }
  function sort(items: FileEntry[]) {
    items.sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1);
    for (const item of items) if (item.children) sort(item.children);
  }
  sort(entries);
  const repoUrl = `https://github.com/${owner}/${repo}`;
  return {
    name: `${owner}/${repo}`, ref, commit: snapshot.sha, repoUrl, entries,
    initialFile: entries.find(item => item.kind === 'file' && /^readme\.(md|markdown)$/i.test(item.name)) ?? null,
    resolveLink(fromPath, href) {
      const result = resolveRelativePath(fromPath, href);
      const file = result && byPath.get(result.path);
      return file ? { file, fragment: result.fragment } : undefined;
    },
    getFileUrl(path) {
      if (!byPath.has(path)) throw new Error('Unknown repository document.');
      return `${repoUrl}/blob/${snapshot.sha}/${path.split('/').map(encodeURIComponent).join('/')}`;
    },
  };
}
