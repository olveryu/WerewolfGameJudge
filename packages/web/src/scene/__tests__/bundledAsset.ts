/**
 * Test helper: the file behind a bundled asset URL. Vitest serves an asset import (`?no-inline`
 * included) under its path from the web package root, the way the Vite dev server does.
 */
import path from 'node:path';

const WEB_ROOT = path.resolve(import.meta.dirname, '../../..');

export function bundledAssetPath(url: string): string {
  return path.join(WEB_ROOT, new URL(url, 'http://localhost').pathname);
}
