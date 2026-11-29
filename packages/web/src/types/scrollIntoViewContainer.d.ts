/**
 * `scrollIntoView({ container })` (CSSOM View): `'nearest'` scrolls only the nearest scroll
 * container, not its ancestors or the page. TypeScript's DOM lib does not list it yet.
 */
interface ScrollIntoViewOptions {
  container?: 'all' | 'nearest';
}
