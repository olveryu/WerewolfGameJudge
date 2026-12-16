/**
 * Contract: the web entry document loads its images in CORS mode, like the client
 * (eslint.config.mjs `IMAGE_LOAD_SELECTORS`, `createCorsImage` in packages/web/src/utils/corsImage.ts).
 *
 * Deploy builds serve the bundled assets from the CDN origin, which echoes
 * `Access-Control-Allow-Origin` for a request with an `Origin` header and omits `Vary: Origin`. A
 * no-cors load caches a copy without that header, and a later CORS load of the same URL reads it,
 * fails its CORS check and shows a broken image (the loading screen's app icon after the home page
 * cached it without CORS, before). The boot splash's <img> and the sign-in page's splash art share
 * one URL, so the document is held to the client's rule: every <img> and every image preload
 * carries `crossorigin="anonymous"`. ESLint does not read HTML, so this test does.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const ENTRY_DOCUMENTS = ['packages/web/index.html'];

/** The image-loading start tags of `html`: <img …> and <link … as="image" …>. */
function imageTags(html: string): string[] {
  const tags = html.match(/<(?:img|link)\b[^>]*>/gi) ?? [];
  return tags.filter((tag) => /^<img\b/i.test(tag) || /\bas\s*=\s*["']image["']/i.test(tag));
}

function hasCorsMode(tag: string): boolean {
  return /\bcrossorigin\s*=\s*["']anonymous["']/i.test(tag);
}

describe('entry document image load mode', () => {
  it.each(ENTRY_DOCUMENTS)('%s loads every image in CORS mode', (file) => {
    const html = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
    const tags = imageTags(html);
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.filter((tag) => !hasCorsMode(tag))).toEqual([]);
  });
});
