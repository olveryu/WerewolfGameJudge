/**
 * One set of viewport breakpoints (`windowClass.ts`). Every width or height media query in the
 * player stylesheets, and every viewport-width comparison in script, either is a window class or
 * is a content threshold registered below with its reason. Admin keeps its own layout rules and is
 * not scanned.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  WINDOW_COMPACT_MAX_HEIGHT,
  WINDOW_COMPACT_MAX_WIDTH,
  WINDOW_EXPANDED_MIN_WIDTH,
} from './windowClass';

const SRC = join(import.meta.dirname, '..');

/** `axis:value` of each window class. */
const WINDOW_CLASSES = new Set([
  `width:${WINDOW_COMPACT_MAX_WIDTH}`,
  `width:${WINDOW_EXPANDED_MIN_WIDTH}`,
  `height:${WINDOW_COMPACT_MAX_HEIGHT}`,
]);

/**
 * Thresholds set by a screen's own content, not by the window class: `file → axis:value`.
 * Each entry's reason is written beside the query in its stylesheet.
 */
const CSS_CONTENT_THRESHOLDS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  // The pinned preview, tabs and footer leave fewer than two rows of cells below this height.
  ['routes/appearance/AppearancePage.css', new Set(['height:640'])],
  // The pinned action zone tightens its margins so more of the scrolling seat column shows.
  ['features/room/components/RoomActionStatus.css', new Set(['height:560'])],
]);

/** Named viewport-width thresholds compared in script, with the file that owns each. */
const SCRIPT_CONTENT_THRESHOLDS: ReadonlyMap<string, string> = new Map([
  // The guess log sits beside the canvas from this width (docs/room-stage-layout-design.md).
  ['games/drawguess/room/DrawGuessRoomScreen.tsx', 'DRAWGUESS_WIDE_LAYOUT_BREAKPOINT'],
  // Six seat columns once each tile stays about 112px wide.
  ['features/room/components/RoomSeatBoard.tsx', 'SEAT_GRID_SIX_COLUMNS_MIN_VIEWPORT'],
]);

const sourceFiles = (pattern: RegExp): string[] =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((file) => pattern.test(file) && !file.startsWith('routes/admin/'))
    .filter((file) => !/(^|\/)__tests__\/|\.test\.tsx?$/.test(file))
    .sort();

/** `axis:value` of every width/height feature in a stylesheet's media queries, prefix or range. */
function viewportQueries(css: string): string[] {
  const found: string[] = [];
  for (const [, query] of css.matchAll(/@media([^{]*)\{/g)) {
    if (query === undefined) throw new Error('Unreachable: @media capture group is required');
    for (const [, axis, value] of query.matchAll(
      /(?:min-|max-)?(width|height)\s*(?::|[<>]=?)\s*(\d+(?:\.\d+)?)px/g,
    )) {
      found.push(`${axis}:${value}`);
    }
    for (const [, value, axis] of query.matchAll(/(\d+(?:\.\d+)?)px\s*[<>]=?\s*(width|height)/g)) {
      found.push(`${axis}:${value}`);
    }
  }
  return found;
}

describe('window classes', () => {
  it('parses both media query syntaxes', () => {
    expect(
      viewportQueries(
        '@media (min-width: 600px) {}\n@media (height < 480px) {}\n@media (840px <= width) {}\n' +
          '@media (prefers-reduced-motion: reduce) {}\n',
      ),
    ).toEqual(['width:600', 'height:480', 'width:840']);
  });

  it('gives every viewport media query a window class or a registered content threshold', () => {
    const stray: string[] = [];
    const used = new Set<string>();
    for (const file of sourceFiles(/\.css$/)) {
      const registered = CSS_CONTENT_THRESHOLDS.get(file) ?? new Set<string>();
      for (const query of viewportQueries(readFileSync(join(SRC, file), 'utf8'))) {
        if (registered.has(query)) used.add(`${file} ${query}`);
        else if (!WINDOW_CLASSES.has(query)) stray.push(`${file} ${query}`);
      }
    }
    expect(stray).toEqual([]);
    // A registration whose query is gone is removed with it.
    const registrations = [...CSS_CONTENT_THRESHOLDS].flatMap(([file, queries]) =>
      [...queries].map((query) => `${file} ${query}`),
    );
    expect(registrations.filter((entry) => !used.has(entry))).toEqual([]);
  });

  it('compares the viewport width in script only with a named class or registered threshold', () => {
    const readers = sourceFiles(/\.tsx?$/).filter((file) =>
      readFileSync(join(SRC, file), 'utf8').includes('useViewportWidth()'),
    );
    expect(readers.length).toBeGreaterThan(0);
    for (const file of readers) {
      const code = readFileSync(join(SRC, file), 'utf8');
      // A bare number against the measured width is a breakpoint with no owner.
      expect(code, file).not.toMatch(/(?:viewportWidth|useViewportWidth\(\))\s*[<>]=?\s*\d/);
      expect(code, file).not.toMatch(/\d\s*[<>]=?\s*(?:viewportWidth|useViewportWidth\(\))/);
    }
    for (const [file, name] of SCRIPT_CONTENT_THRESHOLDS) {
      expect(readers, file).toContain(file);
      expect(readFileSync(join(SRC, file), 'utf8'), file).toMatch(
        new RegExp(`\\bconst ${name} = \\d+;`),
      );
    }
  });
});
