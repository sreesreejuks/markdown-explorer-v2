import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextVersion, readVersion, releaseFiles, releaseNotes, prepareRelease, publishRelease,
} from '../scripts/release.mjs';

const repo = 'example/markdown-explorer';
const sha = 'a'.repeat(40);
const newSha = 'b'.repeat(40);
const oldSha = 'c'.repeat(40);
const refId = 'REF_example_release';
const releaseRef = (head) => ({ ref: 'refs/heads/release/v1.2.4', node_id: refId, object: { sha: head, type: 'commit' } });
const date = '2026-12-30';
const original = {
  'package.json': JSON.stringify({ name: 'app', private: true, version: '1.2.3', dependencies: { react: '^19.0.0' } }),
  'package-lock.json': JSON.stringify({ name: 'app', version: '1.2.3', lockfileVersion: 3, packages: { '': { version: '1.2.3' }, 'node_modules/react': { version: '19.0.0' } } }),
  'CHANGELOG.md': '# Changelog\n\n## [1.2.3](https://example.test) (2026-12-30)\n\nPrevious notes\n',
};
const generated = '## What changed\n\n- Fix rendering';
const planned = releaseFiles(original, repo, 'patch', generated, date);
const prefix = 'repos/' + repo + '/';

function prepApi({ verified = true, stale = false, existingBranch = null, openPr = false, diverged = false } = {}) {
  const calls = [];
  const api = (method, path, body) => {
    calls.push({ method, path, body });
    if (path === prefix + 'git/ref/heads/main') return { object: { sha: stale ? newSha : sha } };
    if (path === prefix + 'releases/tags/v1.2.3') return { tag_name: 'v1.2.3', draft: false };
    if (path === prefix + 'git/ref/tags/v1.2.4' || path === prefix + 'releases/tags/v1.2.4') return null;
    if (path === prefix + 'git/ref/heads/release/v1.2.4') return existingBranch ? releaseRef(existingBranch) : null;
    if (path === prefix + 'pulls?state=open&head=example%3Arelease%2Fv1.2.4') return openPr ? [{ number: 2 }] : [];
    if (path === prefix + 'compare/' + oldSha + '...' + sha) return { status: diverged ? 'diverged' : 'ahead', behind_by: diverged ? 1 : 0 };
    if (path === prefix + 'git/refs/heads/release/v1.2.4' && method === 'PATCH') return releaseRef(sha);
    if (path === prefix + 'releases/generate-notes') return { body: generated };
    if (path === prefix + 'git/refs') return releaseRef(sha);
    if (path === 'graphql') return { data: { createCommitOnBranch: { commit: { oid: newSha } } } };
    if (path === prefix + 'commits/' + newSha) return { commit: { verification: { verified } } };
    if (path === prefix + 'pulls') return { html_url: 'https://github.com/example/markdown-explorer/pull/1' };
    throw new Error('Unexpected API request: ' + path);
  };
  return { api, calls };
}

function publicationApi({ eligible = true, verified = true, tagSha = null, released = false } = {}) {
  const calls = [];
  const api = (method, path, body) => {
    calls.push({ method, path, body });
    if (path === prefix + 'commits/' + sha + '/pulls') return eligible ? [{
      merged_at: date, merge_commit_sha: sha, base: { ref: 'main' },
      head: { ref: 'release/v1.2.4', repo: { full_name: repo } },
    }] : [];
    if (path === prefix + 'commits/' + sha) return { commit: { verification: { verified } } };
    if (path === prefix + 'git/ref/tags/v1.2.4') return tagSha ? { object: { type: 'commit', sha: tagSha } } : null;
    if (path === prefix + 'releases/tags/v1.2.4') return released ? { draft: false, html_url: 'https://example.test/release' } : null;
    if (path === prefix + 'releases') return { html_url: 'https://example.test/release' };
    throw new Error('Unexpected API request: ' + path);
  };
  return { api, calls };
}

test('stable version increments and invalid input', () => {
  assert.equal(nextVersion('1.2.3', 'patch'), '1.2.4');
  assert.equal(nextVersion('1.2.3', 'minor'), '1.3.0');
  assert.equal(nextVersion('1.2.3', 'major'), '2.0.0');
  for (const input of ['v1.2.3', '1.2', '1.2.3-rc.1', '1.02.3', '9007199254740992.0.0']) {
    assert.throws(() => nextVersion(input, 'patch'));
  }
  assert.throws(() => nextVersion('1.2.3', 'arbitrary'));
});

test('version bump preserves dependency versions and updates both lock versions', () => {
  assert.equal(readVersion(planned.files), '1.2.4');
  const lock = JSON.parse(planned.files['package-lock.json']);
  assert.equal(lock.packages['node_modules/react'].version, '19.0.0');
  assert.equal(JSON.parse(planned.files['package.json']).dependencies.react, '^19.0.0');
  assert.match(planned.files['CHANGELOG.md'], /Previous notes/);
  assert.match(releaseNotes(planned.files['CHANGELOG.md'], '1.2.4'), /### What changed/);
  assert.throws(() => releaseNotes(planned.files['CHANGELOG.md'], '1.2.3'));
});

test('rejects inconsistent lockfile version or a public package', () => {
  const lock = JSON.parse(original['package-lock.json']);
  lock.packages[''].version = '1.2.2';
  assert.throws(() => readVersion({ ...original, 'package-lock.json': JSON.stringify(lock) }));
  const pkg = JSON.parse(original['package.json']);
  pkg.private = false;
  assert.throws(() => readVersion({ ...original, 'package.json': JSON.stringify(pkg) }));
});

test('preparation targets only a separate branch and exactly three files', () => {
  const { api, calls } = prepApi();
  const result = prepareRelease({ api, repo, sha, bump: 'patch', files: original, date });
  assert.equal(result.branch, 'release/v1.2.4');
  const create = calls.find((c) => c.method === 'POST' && c.path.endsWith('/git/refs'));
  assert.equal(create.body.ref, 'refs/heads/release/v1.2.4');
  const commit = calls.find((c) => c.path === 'graphql').body.variables.input;
  assert.deepEqual(commit.branch, { id: refId });
  assert.equal(commit.expectedHeadOid, sha);
  assert.deepEqual(commit.fileChanges.additions.map((f) => f.path), ['package.json', 'package-lock.json', 'CHANGELOG.md']);
  assert.equal(calls.find((c) => c.path === prefix + 'pulls').body.base, 'main');
  assert.ok(calls.every((c) => c.method !== 'PATCH'));
});

test('preparation refuses unsigned commits, stale main, open release PRs and diverged branches', () => {
  for (const options of [{ verified: false }, { stale: true }, { existingBranch: sha, openPr: true }, { existingBranch: oldSha, diverged: true }]) {
    const { api, calls } = prepApi(options);
    assert.throws(() => prepareRelease({ api, repo, sha, bump: 'patch', files: original, date }));
    assert.equal(calls.some((c) => c.path === prefix + 'pulls'), false);
    assert.equal(calls.some((c) => c.method === 'PATCH'), false);
  }
});

test('preparation reuses an incomplete branch at main without modifying its ref', () => {
  const { api, calls } = prepApi({ existingBranch: sha });
  prepareRelease({ api, repo, sha, bump: 'patch', files: original, date });
  assert.equal(calls.some((c) => c.path === prefix + 'git/refs' || c.method === 'PATCH'), false);
  assert.deepEqual(calls.find((c) => c.path === 'graphql').body.variables.input.branch, { id: refId });
});

test('preparation fast-forwards an incomplete ancestor branch without force', () => {
  const { api, calls } = prepApi({ existingBranch: oldSha });
  prepareRelease({ api, repo, sha, bump: 'patch', files: original, date });
  assert.deepEqual(calls.find((c) => c.method === 'PATCH').body, { sha, force: false });
  assert.equal(calls.find((c) => c.path === 'graphql').body.variables.input.expectedHeadOid, sha);
});

test('ordinary merge never publishes a release', () => {
  const api = () => { throw new Error('Must not contact GitHub'); };
  assert.equal(publishRelease({ api, repo, sha, previousVersion: '1.2.3', files: original }).skipped, true);
});

test('publishes notes and tags exactly the verified release merge', () => {
  const { api, calls } = publicationApi();
  const result = publishRelease({ api, repo, sha, previousVersion: '1.2.3', files: planned.files });
  assert.equal(result.version, '1.2.4');
  const create = calls.find((c) => c.path === prefix + 'releases');
  assert.equal(create.body.target_commitish, sha);
  assert.equal(create.body.tag_name, 'v1.2.4');
  assert.match(create.body.body, /Fix rendering/);
});

test('publication fails closed for unsupported merge, unsigned commit or existing mismatched tag', () => {
  for (const options of [{ eligible: false }, { verified: false }, { tagSha: newSha }]) {
    const { api, calls } = publicationApi(options);
    assert.throws(() => publishRelease({ api, repo, sha, previousVersion: '1.2.3', files: planned.files }));
    assert.equal(calls.some((c) => c.path === prefix + 'releases'), false);
  }
});

test('release publication is idempotent for an existing release at the verified merge', () => {
  const { api, calls } = publicationApi({ tagSha: sha, released: true });
  assert.equal(publishRelease({ api, repo, sha, previousVersion: '1.2.3', files: planned.files }).skipped, true);
  assert.equal(calls.some((c) => c.path === prefix + 'releases'), false);
});
