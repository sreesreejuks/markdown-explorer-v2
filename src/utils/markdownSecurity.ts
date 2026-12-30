// Markdown is untrusted input. Do not load tracking pixels or active SVG data.
export function isEmbeddedRasterImage(src: string | undefined): boolean {
  return typeof src === 'string' && /^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,[a-z0-9+/]+={0,2}$/i.test(src);
}

// Only allow explicit external HTTP(S) links and in-document anchors here.
// Repository-relative links can be resolved separately against the repository tree.
export function safeMarkdownLink(href: string | undefined): string | undefined {
  if (!href || [...href].some(char => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)) return undefined;
  if (href.startsWith('#')) return href;
  try {
    const url = new URL(href);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    // Not an absolute URL.
  }
  return undefined;
}
