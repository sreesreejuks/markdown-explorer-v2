import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRepositoryUrl, isImportableMarkdown, resolveRelativePath, openPublicGitHubRepository } from '../src/providers/publicGitHub.ts';

const COMMIT = 'a'.repeat(40);
const TREE = 'b'.repeat(40);
const BLOB = 'c'.repeat(40);
const DOC = 'd'.repeat(40);
const README = '# Example\n';
const NOTE = '# Nested\n';
const blob = (path, sha = BLOB, size = README.length, extra = {}) => ({ path, sha, size, type: 'blob', mode: '100644', ...extra });
const response = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers });

test('accepts repository roots and refuses arbitrary hosts or nested URLs', () => {
  assert.deepEqual(parseRepositoryUrl('https://github.com/sreesreejuks/quickNotes/'), { owner: 'sreesreejuks', repo: 'quickNotes' });
  assert.deepEqual(parseRepositoryUrl('https://github.com/org/repo.git'), { owner: 'org', repo: 'repo' });
  for (const bad of ['http://github.com/a/b', 'https://github.com.evil.example/a/b', 'https://name:secret@github.com/a/b', 'https://github.com/a/b/tree/main', 'https://github.com/a/b?x=1', 'https://127.0.0.1/a/b']) {
    assert.throws(() => parseRepositoryUrl(bad));
  }
});

test('imports only supported regular Markdown files under the size cap', () => {
  assert.equal(isImportableMarkdown(blob('docs/Guide.MD')), true);
  for (const item of [blob('.env'), blob('private/.hidden.md'), blob('a/../b.md'), blob('symlink.md', BLOB, 10, { mode: '120000' }), blob('submodule.md', BLOB, 1, { type: 'commit' }), blob('large.md', BLOB, 1024 * 1024 + 1), blob('not-md.txt')]) {
    assert.equal(isImportableMarkdown(item), false, item.path);
  }
});

test('relative links cannot escape the selected snapshot', () => {
  assert.deepEqual(resolveRelativePath('docs/a.md', '../README.md#intro'), { path: 'README.md', fragment: 'intro' });
  assert.deepEqual(resolveRelativePath('README.md', 'docs/a%20b.md'), { path: 'docs/a b.md', fragment: undefined });
  for (const bad of ['../../outside.md', '//evil.example/x.md', 'https://example.com/x.md', 'docs/%2fetc.md', 'docs/%5cfoo.md', 'docs/%zz.md']) {
    assert.equal(resolveRelativePath('README.md', bad), undefined);
  }
});

test('opens an immutable public snapshot, loads README lazily, and caches repeated reads', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url);
    assert.ok(url.startsWith('https://api.github.com/repos/org/repo'));
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers.Authorization, undefined);
    if (url.endsWith('/repo')) return response({ private: false, default_branch: 'main' });
    if (url.endsWith('/commits/feature%2Fdocs')) return response({ sha: COMMIT, commit: { tree: { sha: TREE } } });
    if (url.endsWith(`/git/trees/${TREE}?recursive=1`)) return response({ truncated: false, tree: [blob('README.md'), blob('docs/note.md', DOC, NOTE.length), blob('.env')] });
    if (url.endsWith(`/git/blobs/${BLOB}`)) return response({ encoding: 'base64', content: Buffer.from(README).toString('base64'), size: README.length });
    throw new Error('Unexpected URL: ' + url);
  });
  const workspace = await openPublicGitHubRepository('https://github.com/org/repo', 'feature/docs');
  assert.equal(workspace.commit, COMMIT);
  assert.equal(workspace.initialFile.name, 'README.md');
  assert.equal(calls.length, 3);
  assert.equal(workspace.getFileUrl('README.md'), `https://github.com/org/repo/blob/${COMMIT}/README.md`);
  assert.equal(workspace.resolveLink('README.md', 'docs/note.md#heading').file.path, 'docs/note.md');
  assert.equal(workspace.resolveLink('README.md', '.env'), undefined);
  assert.equal(await workspace.initialFile.remote.readText(), README);
  assert.equal(await workspace.initialFile.remote.readText(), README);
  assert.equal(calls.length, 4);
  assert.equal(workspace.initialFile.handle, undefined);
});

test('rejects private repositories and reports anonymous rate limits', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => response({ private: true, default_branch: 'main' }));
  await assert.rejects(openPublicGitHubRepository('https://github.com/org/repo'), /Only public/);
  mock.mock.mockImplementation(async () => response({}, 403, { 'x-ratelimit-remaining': '0' }));
  await assert.rejects(openPublicGitHubRepository('https://github.com/org/repo'), /rate limit/i);
  mock.mock.mockImplementation(async () => response({}, 404));
  await assert.rejects(openPublicGitHubRepository('https://github.com/org/repo'), /Private repositories are not supported/);
});

test('fails explicitly on a truncated repository tree', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/repo')) return response({ private: false, default_branch: 'main' });
    if (url.endsWith('/commits/main')) return response({ sha: COMMIT, commit: { tree: { sha: TREE } } });
    return response({ truncated: true, tree: [] });
  });
  await assert.rejects(openPublicGitHubRepository('https://github.com/org/repo'), /too large/i);
});
