import GithubSlugger from 'github-slugger';
import type { Root, RootContent } from 'hast';

const HEADING_PREFIX = 'md-heading-';
const HEADING_SELECTOR = 'h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]';

function headingText(node: RootContent): string {
  if (node.type === 'text') return node.value;
  return node.type === 'element' ? node.children.map(headingText).join('') : '';
}

/** Assign GitHub-style, unique IDs before React renders inline heading markup. */
export function rehypeMarkdownAnchors() {
  return (tree: Root) => {
    const slugger = new GithubSlugger();
    function walk(node: Root | RootContent) {
      if (node.type === 'element' && /^h[1-6]$/.test(node.tagName)) {
        node.properties.id = HEADING_PREFIX + slugger.slug(headingText(node));
      }
      if (node.type === 'root' || node.type === 'element') node.children.forEach(walk);
    }
    walk(tree);
  };
}

const legacySlug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** Look up only generated headings inside the active Markdown preview. */
export function findMarkdownHeading(root: HTMLElement, fragment: string): HTMLElement | undefined {
  let decoded: string;
  try { decoded = decodeURIComponent(fragment); } catch { return; }
  const headings = Array.from(root.querySelectorAll<HTMLElement>(HEADING_SELECTOR))
    .filter(heading => heading.id.startsWith(HEADING_PREFIX));
  const exact = headings.find(heading => heading.id === HEADING_PREFIX + decoded);
  if (exact) return exact;

  // Older notes sometimes use the simplified ASCII slug or omit section numbers.
  // Never guess when multiple headings could match; exact GitHub IDs take priority.
  const alias = legacySlug(decoded);
  if (!alias) return;
  const matches = headings.filter(heading => {
    const text = heading.textContent ?? '';
    const unnumbered = text.replace(/^\s*\d+(?:\.\d+)*[.)]?\s+/, '');
    return legacySlug(text) === alias || legacySlug(unnumbered) === alias;
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export function scrollToMarkdownHeading(root: HTMLElement | null, fragment: string): boolean {
  if (!root) return false;
  const target = findMarkdownHeading(root, fragment);
  if (!target) return false;
  target.scrollIntoView({ block: 'start', behavior: 'auto' });
  return true;
}
