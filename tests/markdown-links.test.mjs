import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import { rehypeMarkdownAnchors, findMarkdownHeading, scrollToMarkdownHeading } from '../src/utils/markdownAnchors.ts';
import { indexMarkdownFiles, resolveLocalMarkdownLink } from '../src/utils/markdownLinks.ts';

const heading = (slug, textContent) => ({ id: 'md-heading-' + slug, textContent });
const preview = (...headings) => ({ querySelectorAll: () => headings });

test('rendered Markdown headings use GitHub-compatible IDs for inline markup, punctuation, accents, duplicates and all levels', () => {
  const md = '# **Introduction**\n\n## API: `Server`\n\n### Café & Setup\n\n#### API: Server\n\n##### Kube_proxy\n\n###### 1. Next steps\n';
  const html = renderToStaticMarkup(React.createElement(ReactMarkdown, { rehypePlugins: [rehypeMarkdownAnchors], skipHtml: true }, md));
  for (const id of ['introduction', 'api-server', 'café--setup', 'api-server-1', 'kube_proxy', '1-next-steps']) {
    assert.ok(html.includes('id="md-heading-' + id + '"'), html);
  }
  const second = renderToStaticMarkup(React.createElement(ReactMarkdown, { rehypePlugins: [rehypeMarkdownAnchors] }, '# Introduction'));
  assert.ok(second.includes('id="md-heading-introduction"'));
});

test('anchor targeting preserves exact Unicode and duplicate suffixes, accepts unique legacy/numbered aliases, and rejects ambiguity', () => {
  const first = heading('api-server', 'API: Server');
  const second = heading('api-server-1', 'API: Server');
  const numbered = heading('1-introduction', '1. Introduction');
  const accented = heading('café--setup', 'Café & Setup');
  const unrelated = { id: 'introduction', textContent: 'outside scope' };
  const root = preview(first, second, numbered, accented, unrelated);
  assert.equal(findMarkdownHeading(root, 'api-server-1'), second);
  assert.equal(findMarkdownHeading(root, 'caf%C3%A9--setup'), accented);
  assert.equal(findMarkdownHeading(root, 'introduction'), numbered);
  assert.equal(findMarkdownHeading(root, 'API%20Server'), undefined);
  assert.equal(findMarkdownHeading(root, '%zz'), undefined);
  assert.equal(findMarkdownHeading(root, 'missing'), undefined);
  assert.equal(findMarkdownHeading(preview(unrelated), 'introduction'), undefined);
  let scroll;
  first.scrollIntoView = options => { scroll = options; };
  assert.equal(scrollToMarkdownHeading(root, 'api-server'), true);
  assert.deepEqual(scroll, { block: 'start', behavior: 'auto' });
});

test('local relative links can only resolve already-selected Markdown files, including fallback folder roots', () => {
  const guide = { kind: 'file', name: 'Guide.md', path: 'docs/Guide.md' };
  const readme = { kind: 'file', name: 'README.md', path: 'README.md' };
  const index = indexMarkdownFiles([readme, { kind: 'directory', name: 'docs', path: 'docs', children: [guide, { kind: 'file', name: 'secret.txt', path: 'docs/secret.txt' }] }]);
  assert.deepEqual(resolveLocalMarkdownLink(index, 'README.md', 'docs/Guide.md#setup'), { file: guide, fragment: 'setup' });
  assert.deepEqual(resolveLocalMarkdownLink(index, guide.path, '../README.md'), { file: readme, fragment: undefined });
  for (const bad of ['../outside.md', 'docs/%2FGuide.md', 'docs/%5cGuide.md', 'https://example.org/Guide.md', 'file:///etc/passwd', 'javascript:alert(1)', '//example.org/Guide.md', 'docs/secret.txt', 'missing.md']) {
    assert.equal(resolveLocalMarkdownLink(index, 'README.md', bad), undefined, bad);
  }
  const fallback = { ...guide, path: 'Notes/docs/Guide.md' };
  const fallbackIndex = indexMarkdownFiles([fallback]);
  assert.equal(resolveLocalMarkdownLink(fallbackIndex, fallback.path, '/docs/Guide.md', 'Notes')?.file, fallback);
  assert.equal(resolveLocalMarkdownLink(fallbackIndex, fallback.path, '../../Notes/docs/Guide.md', 'Notes'), undefined);
});
