/**
 * One set of viewport breakpoints (`windowClass.ts`), checked as an allowlist. Every size condition
 * in a player stylesheet's `@media` or `@container` prelude, every `matchMedia` query, and every
 * comparison in script between a viewport measure and a constant is either a window class or a
 * threshold registered below with its reason; anything else fails. What the scan follows is listed
 * in `__tests__/support/viewportThresholds.ts`. Admin keeps its own layout rules and is not scanned.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  preludeFeatures,
  type ScriptThreshold,
  stylesheetConditions,
  ViewportScript,
} from '@/__tests__/support/viewportThresholds';

import {
  WINDOW_COMPACT_MAX_HEIGHT,
  WINDOW_COMPACT_MAX_WIDTH,
  WINDOW_EXPANDED_MIN_WIDTH,
} from './windowClass';

const SRC = join(import.meta.dirname, '..');
const WINDOW_CLASS_FILE = 'theme/windowClass.ts';

/** The window classes as viewport media features. */
const WINDOW_CLASS_FEATURES: ReadonlySet<string> = new Set([
  `@media width:${WINDOW_COMPACT_MAX_WIDTH}px`,
  `@media width:${WINDOW_EXPANDED_MIN_WIDTH}px`,
  `@media height:${WINDOW_COMPACT_MAX_HEIGHT}px`,
]);
const WINDOW_CLASS_NAMES: ReadonlySet<string> = new Set([
  'WINDOW_COMPACT_MAX_WIDTH',
  'WINDOW_EXPANDED_MIN_WIDTH',
  'WINDOW_COMPACT_MAX_HEIGHT',
]);

/**
 * Thresholds set by a screen's own content, not by the window class: `file → rule axis:value`.
 * A viewport query's reason is written beside it in the stylesheet; a container query sizes a
 * component to its own box.
 */
const STYLESHEET_THRESHOLDS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  // The pinned preview, tabs and footer leave fewer than two rows of cells below this height.
  ['routes/appearance/AppearancePage.css', new Set(['@media height:640px'])],
  // The pinned action zone tightens its margins so more of the scrolling seat column shows.
  ['features/room/components/RoomActionStatus.css', new Set(['@media height:560px'])],
  // Five lookup cells keep their labels beside the icons from this bar width.
  ['features/room/components/RoomActionZone.css', new Set(['@container inline-size:388px'])],
  // The rate table's columns stop fitting their headings below this width.
  ['routes/gacha/components/RateDisclosureModal.css', new Set(['@container width:30rem'])],
  // Shelf columns from the box sizes (gameShelfColumns.contract.test.ts derives the sums).
  [
    'routes/games/GameCabinet.css',
    new Set([
      '@container width:calc(3*83px+2*14px)',
      '@container width:calc(2*83px+14px)',
      '@container width:calc(2*120px+14px)',
    ]),
  ],
  // Home cards drop decoration before their titles wrap (reasons beside each query).
  [
    'routes/home/HomePage.css',
    new Set(['@container width:339px', '@container width:259px', '@container width:299px']),
  ],
]);

/** Named viewport thresholds compared in script: `file → const name`. */
const SCRIPT_THRESHOLDS: ReadonlyMap<string, string> = new Map([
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

const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');

function isAllowedScriptThreshold(threshold: ScriptThreshold): boolean {
  return threshold.names.some(
    ({ file, name }) =>
      (file === WINDOW_CLASS_FILE && WINDOW_CLASS_NAMES.has(name)) ||
      SCRIPT_THRESHOLDS.get(file) === name,
  );
}

describe('viewport threshold scan', () => {
  it('reads prefix and range features, nested calc() included', () => {
    expect(
      stylesheetConditions(
        '@media (min-width: 600px) {}\n@media (height < 480px) {}\n@media (840px <= width) {}\n' +
          '@media (prefers-reduced-motion: reduce) {}\n@media (orientation: landscape) {}\n' +
          '@container shelf (width < calc(2 * 83px + 14px)) {}\n' +
          '@container style(--density: compact) {}\n',
      ).map(({ rule, feature }) => `${rule} ${feature}`),
    ).toEqual([
      '@media width:600px',
      '@media height:480px',
      '@media width:840px',
      '@media orientation:landscape',
      '@container width:calc(2*83px+14px)',
    ]);
    expect(preludeFeatures('(400px < width <= 700px)')).toEqual(['width:400px', 'width:700px']);
  });

  it('throws on a size feature it cannot read', () => {
    expect(() => preludeFeatures('(width >= )')).toThrow('[viewport scan]');
  });

  it('follows a measure through names, helpers, imports, props and state to any constant', () => {
    const script = new ViewportScript(
      new Map([
        ['limits.ts', 'export const WIDE = 2 * 350;\nexport const SIZES = { tall: 700 } as const;'],
        [
          'size.ts',
          'export function width(): number {\n  return window.innerWidth;\n}\n' +
            'export const tall = (h: number) => h >= 700;',
        ],
        [
          'a.tsx',
          "import { WIDE, SIZES } from './limits';\nimport { width, tall } from './size';\n" +
            'function Panel({ w }: { w: number }) {\n  return w > WIDE ? null : <div />;\n}\n' +
            'function Box(props: { w: number; n: number }) {\n' +
            '  return props.w >= 300 || props.n > 3 ? null : <div />;\n}\n' +
            'export function A() {\n  const measured = width() - 16;\n' +
            '  const [kept, setKept] = useState(0);\n  setKept(document.documentElement.clientHeight);\n' +
            '  tall(visualViewport.height);\n' +
            '  return measured < 500 || kept > SIZES.tall ? <Panel w={measured} /> : <Box w={measured} n={2} />;\n}\n' +
            "matchMedia(`(min-width: ${WIDE}px)`);\nwindow.matchMedia('(orientation: portrait)');",
        ],
      ]),
    );
    expect(
      script
        .thresholds()
        .map(({ file, text, value, names }) =>
          [`${file} ${text} = ${value}`, ...names.map(({ name }) => name)].join(' '),
        ),
    ).toEqual([
      'size.ts h >= 700 = 700',
      'a.tsx w > WIDE = 700 WIDE',
      'a.tsx props.w >= 300 = 300',
      'a.tsx measured < 500 = 500',
      'a.tsx kept > SIZES.tall = 700 SIZES.tall',
    ]);
    expect(script.mediaQueries().map(({ query }) => query)).toEqual([
      '(min-width: 700px)',
      '(orientation: portrait)',
    ]);
  });

  it('ignores comparisons between two measures and with values that are not constants', () => {
    const script = new ViewportScript(
      new Map([
        [
          'a.ts',
          'const start = window.innerHeight;\nexport const shrank = (limit: number) =>\n' +
            '  window.innerHeight < start || window.innerWidth > limit;',
        ],
      ]),
    );
    expect(script.thresholds()).toEqual([]);
  });

  it('throws on a matchMedia query that is not a constant', () => {
    const script = new ViewportScript(
      new Map([['a.ts', 'export const q = (px: number) => matchMedia(`(width > ${px}px)`);']]),
    );
    expect(() => script.mediaQueries()).toThrow('matchMedia query is not a constant at a.ts:1');
  });
});

describe('window classes', () => {
  it('gives every stylesheet size condition a window class or a registered threshold', () => {
    const stray: string[] = [];
    const used = new Set<string>();
    for (const file of sourceFiles(/\.css$/)) {
      const registered = STYLESHEET_THRESHOLDS.get(file) ?? new Set<string>();
      for (const { rule, feature, line } of stylesheetConditions(read(file))) {
        const key = `${rule} ${feature}`;
        if (registered.has(key)) used.add(`${file} ${key}`);
        else if (!WINDOW_CLASS_FEATURES.has(key)) stray.push(`${file}:${line} ${key}`);
      }
    }
    expect(stray).toEqual([]);
    // A registration whose query is gone is removed with it.
    const registrations = [...STYLESHEET_THRESHOLDS].flatMap(([file, keys]) =>
      [...keys].map((key) => `${file} ${key}`),
    );
    expect(registrations.filter((entry) => !used.has(entry))).toEqual([]);
  });

  const script = new ViewportScript(
    new Map(sourceFiles(/\.tsx?$/).map((file) => [file, read(file)])),
  );

  it('compares a viewport measure in script only with a window class or a registered name', () => {
    const thresholds = script.thresholds();
    expect(
      thresholds
        .filter((threshold) => !isAllowedScriptThreshold(threshold))
        .map(({ file, line, text }) => `${file}:${line} ${text}`),
    ).toEqual([]);
    // The scan reaches the known readers through `useViewportWidth`, helpers and imports.
    expect(new Set(thresholds.map(({ file }) => file))).toEqual(
      new Set([
        'components/BottomSheet.tsx',
        'components/sheetSize.ts',
        'features/room/components/RoomSeatBoard.tsx',
        ...SCRIPT_THRESHOLDS.keys(),
      ]),
    );
    // A registration whose comparison is gone is removed with it.
    for (const [file, name] of SCRIPT_THRESHOLDS) {
      const reached = thresholds.some((threshold) =>
        threshold.names.some((item) => item.file === file && item.name === name),
      );
      expect(reached, `${file} ${name}`).toBe(true);
    }
  });

  it('queries the viewport in matchMedia only at a window class', () => {
    const stray = script.mediaQueries().flatMap(({ file, line, query }) =>
      preludeFeatures(query)
        .map((feature) => `@media ${feature}`)
        .filter((key) => !WINDOW_CLASS_FEATURES.has(key))
        .map((key) => `${file}:${line} ${key}`),
    );
    expect(stray).toEqual([]);
  });
});
