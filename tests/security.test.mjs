import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEmbeddedRasterImage, safeMarkdownLink } from '../src/utils/markdownSecurity.ts';
import { writeLocalFile } from '../src/utils/saveFile.ts';
import { readFileSync } from 'node:fs';

test('only embedded raster images load automatically', () => {
  assert.equal(isEmbeddedRasterImage('data:image/png;base64,AA=='), true);
  for (const value of ['https://tracker.example/a.png', '/image.png', 'data:image/svg+xml;base64,AA==', 'javascript:alert(1)', undefined]) {
    assert.equal(isEmbeddedRasterImage(value), false);
  }
});

test('only explicit HTTP(S) links and anchors are navigable', () => {
  assert.equal(safeMarkdownLink('https://example.com/docs'), 'https://example.com/docs');
  assert.equal(safeMarkdownLink('#heading'), '#heading');
  for (const value of ['javascript:alert(1)', 'data:text/html,hi', '//example.com', 'https://user:pass@example.com', 'file:///tmp/foo', 'docs/README.md']) {
    assert.equal(safeMarkdownLink(value), undefined);
  }
});

test('save writes once and closes the selected target', async () => {
  const calls = [];
  const handle = { createWritable: async () => ({ write: async value => calls.push(value), close: async () => calls.push('close'), abort: async () => calls.push('abort') }) };
  await writeLocalFile(handle, 'document');
  assert.deepEqual(calls, ['document', 'close']);
});

test('a failed write aborts and does not report success', async () => {
  const calls = [];
  const handle = { createWritable: async () => ({ write: async () => { throw new Error('write failed'); }, close: async () => calls.push('close'), abort: async () => calls.push('abort') }) };
  await assert.rejects(writeLocalFile(handle, 'document'), /write failed/);
  assert.deepEqual(calls, ['abort']);
});

test('production entry point and deployment policies do not load external scripts', () => {
  assert.doesNotMatch(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /<script[^>]+src="https?:/);
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const headers = Object.fromEntries(config.headers[0].headers.map(({key,value}) => [key,value]));
  assert.match(headers['Content-Security-Policy'], /script-src 'self';/);
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.equal(headers['Referrer-Policy'], 'no-referrer');
  assert.match(readFileSync(new URL('../nginx.conf', import.meta.url), 'utf8'), /script-src 'self';/);
});
