/**
 * Raw style values outside this stylesheet are rejected by Stylelint (`pnpm run lint:css`,
 * `stylelint.config.mjs`).
 *
 * Corners are named by purpose (UI drift lock plan §4 P3): components read `--radius-control`,
 * `--radius-card` …; the raw scale (`--radius-12` …) is read by this stylesheet alone, which the
 * Stylelint config enforces and the last case pins.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import stylelint from 'stylelint';

import { colors } from './colors';

const tokens = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8');
const REPO_ROOT = join(import.meta.dirname, '../../../..');

async function rulesBrokenBy(file: string, code: string): Promise<string[]> {
  const { results } = await stylelint.lint({
    code,
    codeFilename: join(REPO_ROOT, file),
    configFile: join(REPO_ROOT, 'stylelint.config.mjs'),
  });
  return results.flatMap((result) => result.warnings.map((warning) => warning.rule));
}

async function messagesFrom(file: string, code: string): Promise<string[]> {
  const { results } = await stylelint.lint({
    code,
    codeFilename: join(REPO_ROOT, file),
    configFile: join(REPO_ROOT, 'stylelint.config.mjs'),
  });
  return results.flatMap((result) => result.warnings.map((warning) => warning.text));
}

describe('theme tokens', () => {
  it('gives every corner purpose one step of the raw scale', () => {
    const purposes = {
      control: 12,
      card: 16,
      'card-nested': 12,
      inset: 8,
      tight: 4,
      pill: 9999,
      round: 9999,
    };
    for (const [purpose, px] of Object.entries(purposes)) {
      expect(tokens).toMatch(new RegExp(`--radius-${purpose}:\\s*var\\(--radius-${px}\\);`));
    }
  });

  it('pins the raw radius scale and the ellipse to their values', () => {
    for (const px of [4, 8, 12, 16, 9999]) {
      expect(tokens).toMatch(new RegExp(`--radius-${px}:\\s*${px}px;`));
    }
    expect(tokens).toMatch(/--radius-ellipse:\s*50%;/);
  });

  it(
    'keeps raw units out of custom properties outside tokens.css',
    { timeout: 60_000 },
    async () => {
      const component = 'packages/web/src/components/Probe.css';
      expect(await rulesBrokenBy(component, '.probe { --r: 13px; }\n')).toEqual([
        'declaration-property-unit-allowed-list',
      ]);
      expect(await rulesBrokenBy(component, '.probe { --r: var(--radius-control); }\n')).toEqual(
        [],
      );
      expect(await rulesBrokenBy(component, '.probe { --scale: 0.96; }\n')).toEqual([]);
      expect(
        await rulesBrokenBy('packages/web/src/theme/tokens.css', ':root { --size-probe: 13px; }\n'),
      ).toEqual([]);
    },
  );

  it('lets only a shared component sheet style its classes', { timeout: 60_000 }, async () => {
    const game = 'packages/web/src/games/probe/Probe.css';
    expect(await rulesBrokenBy(game, '.probe-row > .button { width: 100%; }\n')).toEqual([
      'selector-disallowed-list',
    ]);
    expect(
      await rulesBrokenBy(game, '.probe .icon-button[data-active] { color: red; }\n'),
    ).toContain('selector-disallowed-list');
    // A `button` element selector reaches a shared <Button> too; a native button names its own class.
    expect(await rulesBrokenBy(game, '.probe-row > button { flex: 1; }\n')).toEqual([
      'selector-disallowed-list',
    ]);
    expect(await rulesBrokenBy(game, 'button.probe-key { padding: 0; }\n')).toEqual([]);
    expect(await rulesBrokenBy(game, '.probe .name-style { font-size: 0; }\n')).toEqual([
      'selector-disallowed-list',
    ]);
    expect(await rulesBrokenBy(game, '.probe .room-task-viewport { padding: 0; }\n')).toEqual([
      'selector-disallowed-list',
    ]);
    expect(
      await rulesBrokenBy('packages/web/src/global.css', 'button { font: inherit; }\n'),
    ).toEqual([]);
    // Excluding a shared component from a page-wide rule is allowed.
    expect(await rulesBrokenBy(game, '.probe > :not(.icon-button) { padding: 0; }\n')).toEqual([]);
    expect(
      await rulesBrokenBy(
        'packages/web/src/components/Button.css',
        ".button[data-size='sm'] { padding: 0; }\n",
      ),
    ).toEqual([]);
  });

  it('stacks dialogs and drawers in AppDialog.css alone', { timeout: 60_000 }, async () => {
    const component = 'packages/web/src/components/Probe.css';
    const appDialog = 'packages/web/src/components/AppDialog.css';
    for (const read of ['--layer-overlay', '--layer-index', '--z-index']) {
      expect(
        await rulesBrokenBy(component, `.probe { z-index: var(${read}, 0); }\n`),
        read,
      ).toEqual(['declaration-property-value-disallowed-list']);
      expect(
        await rulesBrokenBy(appDialog, `.app-dialog-probe { z-index: var(${read}, 0); }\n`),
      ).toEqual([]);
    }
    // Ark's part attributes and a dialog's role or modality are AppDialog.css's alone, in any case.
    for (const selector of [
      '[data-scope=drawer]',
      "[DATA-PART='positioner']",
      '[Data-Scope]',
      '[data-part]',
      ":not([data-scope='dialog'])",
      '[aria-modal]',
      '[ARIA-MODAL=true]',
    ]) {
      expect(
        await rulesBrokenBy(component, `.probe ${selector} { opacity: 0; }\n`),
        selector,
      ).toEqual(['selector-attribute-name-disallowed-list']);
      expect(await rulesBrokenBy(appDialog, `${selector} { opacity: 0; }\n`), selector).toEqual([]);
    }
    for (const selector of ['[role=dialog]', "[role='alertdialog']", "[ROLE = 'Dialog' i]"]) {
      expect(
        await rulesBrokenBy(component, `.probe ${selector} { opacity: 0; }\n`),
        selector,
      ).toEqual(['selector-disallowed-list']);
    }
    // Other roles stay selectable.
    expect(await rulesBrokenBy(component, ".probe[role='region'] { opacity: 0; }\n")).toEqual([]);
    // A primitive's own part class sets no z-index, `all` or layer property outside AppDialog.css.
    const primitive = 'packages/web/src/features/assistant/components/Assistant.css';
    for (const [declaration, rule] of [
      ['z-index: var(--layer-floating-control)', ".assistant-positioner[data-state='open']"],
      ['Z-INDEX: var(--layer-raised)', '.assistant-window'],
      ['all: unset', '.assistant-window'],
      ['--layer-index: 99 !important', '.assistant-window'],
      ['--z-index: 99', '.assistant-positioner'],
    ] as const) {
      expect(await rulesBrokenBy(primitive, `${rule} { ${declaration}; }\n`), rule).toEqual([
        'rule-selector-property-disallowed-list',
      ]);
      expect(await rulesBrokenBy(appDialog, `${rule} { ${declaration}; }\n`), rule).toEqual([]);
    }
    // Inside a part, its own content still layers.
    expect(
      await rulesBrokenBy(
        primitive,
        '.assistant-window .assistant-probe { z-index: var(--layer-raised); }\n',
      ),
    ).toEqual([]);
    // The overlay base every part reads is declared by tokens.css alone, on any selector.
    for (const [file, rule] of [
      [component, '.probe'],
      [component, 'body'],
      [component, ':root'],
      [primitive, '.assistant-window'],
      [appDialog, "[data-part='content']"],
    ] as const) {
      expect(await rulesBrokenBy(file, `${rule} { --layer-overlay: 1; }\n`), rule).toEqual([
        'property-disallowed-list',
      ]);
    }
    expect(
      await rulesBrokenBy(
        'packages/web/src/theme/tokens.css',
        ':root { --layer-overlay: 1000; }\n',
      ),
    ).toEqual([]);
  });

  it('lets only tokens.css read the raw radius scale', { timeout: 60_000 }, async () => {
    const component = 'packages/web/src/components/Probe.css';
    expect(await rulesBrokenBy(component, '.probe { border-radius: var(--radius-12); }\n')).toEqual(
      ['declaration-property-value-disallowed-list'],
    );
    expect(
      await rulesBrokenBy(component, '.probe { border-radius: var(--radius-control); }\n'),
    ).toEqual([]);
    expect(
      await rulesBrokenBy(
        'packages/web/src/theme/tokens.css',
        ':root { --radius-probe: var(--radius-12); }\n',
      ),
    ).toEqual([]);
  });

  it(
    'sizes every header as the header band, the notch inset included',
    { timeout: 60_000 },
    async () => {
      expect(tokens).toMatch(
        /--size-header-band:\s*calc\(var\(--size-header\) \+ env\(safe-area-inset-top\)\);/,
      );
      const component = 'packages/web/src/components/Probe.css';
      expect(
        await rulesBrokenBy(component, '.probe { min-height: var(--size-header); }\n'),
      ).toEqual(['declaration-property-value-disallowed-list']);
      for (const bare of ['var(--size-header, 56px)', 'var( --size-header )']) {
        expect(await rulesBrokenBy(component, `.probe { min-height: ${bare}; }\n`)).toEqual([
          'declaration-property-value-disallowed-list',
        ]);
      }
      // The band alone is a size only with its inset padding, which the shared class pairs.
      for (const size of [
        'min-height: var(--size-header-band)',
        'height: var(--size-header-band, 56px)',
        'block-size: calc(var(--size-header-band))',
      ]) {
        expect(await rulesBrokenBy(component, `.probe { ${size}; }\n`), size).toEqual([
          'declaration-property-value-disallowed-list',
        ]);
      }
      // Offsetting by the band is reading it, not sizing with it.
      for (const offset of [
        'top: var(--size-header-band)',
        'scroll-padding-top: var(--size-header-band)',
        'top: calc(var(--size-header-band) + var(--space-small))',
        'min-height: calc(100dvh - var(--size-header-band))',
      ]) {
        expect(await rulesBrokenBy(component, `.probe { ${offset}; }\n`), offset).toEqual([]);
      }
      expect(
        await rulesBrokenBy(
          'packages/web/src/components/HeaderSurface.css',
          '.page-header-band { min-height: var(--size-header-band); }\n',
        ),
      ).toEqual([]);
      // A header rule sets inline padding only: block padding or a height of its own would tie
      // with the band class on specificity and win or lose on stylesheet order.
      for (const [sheet, header] of [
        ['packages/web/src/components/ScreenHeader.css', 'screen-header'],
        ['packages/web/src/features/room/components/RoomShell.css', 'room-header'],
      ] as const) {
        for (const block of [
          'padding: 0 var(--space-small)',
          'padding-top: 0',
          'padding-block: 0',
          'min-height: 0',
          'box-sizing: content-box',
        ]) {
          expect(await rulesBrokenBy(sheet, `.${header} { ${block}; }\n`), block).toEqual([
            'rule-selector-property-disallowed-list',
          ]);
        }
        expect(
          await rulesBrokenBy(sheet, `.${header} { padding-inline: var(--space-small); }\n`),
        ).toEqual([]);
        expect(await rulesBrokenBy(sheet, `.${header}-title { padding: 0; }\n`)).toEqual([]);
      }
      // The header rule binds the header itself, not a child inside it.
      const room = 'packages/web/src/features/room/components/RoomShell.css';
      expect(
        await rulesBrokenBy(room, '.room-header > .room-header-side { height: 0; }\n'),
      ).toEqual([]);
      // A header inside `:not()` is not the box the rule styles.
      expect(await rulesBrokenBy(room, '.x:not(.room-header) { padding: 0; }\n')).toEqual([]);
      // One selector naming a header and an avatar answers to both lists, and the message names
      // the rule the property broke, not whichever class the selector happens to contain.
      const header = 'page-header-band class';
      const avatar = 'the avatar shape has one source';
      for (const [code, message] of [
        ['.screen-header, .profile-avatar { padding: 0; }', header],
        // Prettier puts each selector of a list on its own line.
        ['.profile-avatar,\n.screen-header { padding: 0; }', header],
        ['.screen-header,\n.profile-avatar { padding: 0; }', header],
        ['.screen-header, .profile-avatar { border-radius: 0; }', avatar],
        ['.room-header .account-entry-avatar { border-radius: 0; }', avatar],
      ] as const) {
        const messages = (await messagesFrom(room, `${code}\n`)).filter(
          (text) => text.includes(header) || text.includes(avatar),
        );
        expect(messages, code).toEqual([expect.stringContaining(message)]);
      }
    },
  );

  it('lets only the shared sideways scroller hide a scrollbar', { timeout: 60_000 }, async () => {
    // A hidden scrollbar must come with the edge fades (inlineScroller.css), the only cue left.
    const page = 'packages/web/src/routes/probe/Probe.css';
    expect(await rulesBrokenBy(page, '.probe-row { scrollbar-width: none; }\n')).toEqual([
      'property-disallowed-list',
    ]);
    expect(
      await rulesBrokenBy(
        'packages/web/src/components/inlineScroller.css',
        '.inline-scroller { scrollbar-width: none; }\n',
      ),
    ).toEqual([]);
    // The override lifts that one property only: the rest of the list, and its message, hold.
    expect(
      await messagesFrom(
        'packages/web/src/components/inlineScroller.css',
        '.inline-scroller { --avatar-corner-ratio: 0; }\n',
      ),
    ).toEqual([expect.stringContaining('config/avatarShape.ts publishes the avatar corner ratio')]);
  });

  it('lifts every sheet off the bottom edge at one breakpoint, owned by sheetSize.ts', async () => {
    const read = (file: string) => readFileSync(join(REPO_ROOT, file), 'utf8');
    // The placement is resolved in JS by isSheetDocked; no stylesheet of the sheet shell keeps a
    // copy, in the prefix syntax or the range syntax (Media Queries Level 4).
    const rule = 'media-feature-name-disallowed-list';
    for (const file of [
      'packages/web/src/components/AppDialog.css',
      'packages/web/src/components/BottomSheet.css',
      'packages/web/src/components/PanelDialog.css',
      'packages/web/src/components/PickerSheet.css',
    ]) {
      expect(await rulesBrokenBy(file, read(file)), file).not.toContain(rule);
      // One stylesheet, one query per line: each width query is flagged on its own line and the
      // reduced-motion query (the last line) is not.
      const queries = [
        '(min-width: 600px)',
        '(max-width: 599px)',
        '(width >= 600px)',
        '(600px <= width)',
        '(400px < width < 600px)',
        '(max-device-width: 599px)',
        '(prefers-reduced-motion: reduce)',
      ];
      const code = queries.map((query) => `@media ${query} {\n}\n`).join('');
      const { results } = await stylelint.lint({
        code,
        codeFilename: join(REPO_ROOT, file),
        configFile: join(REPO_ROOT, 'stylelint.config.mjs'),
      });
      const flagged = results
        .flatMap((result) => result.warnings)
        .filter((warning) => warning.rule === rule)
        .map((warning) => queries[(warning.line - 1) / 2]);
      expect(flagged, file).toEqual(queries.slice(0, -1));
    }
    // One measure and one comparison: everything else asks isSheetDocked with useViewportWidth.
    const src = join(REPO_ROOT, 'packages/web/src');
    const readers = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/(^|\/)__tests__\/|\.test\.tsx?$/.test(file))
      .filter((file) => readFileSync(join(src, file), 'utf8').includes('SHEET_DOCK_MAX_VIEWPORT'));
    expect(readers).toEqual(['components/sheetSize.ts']);
    const toolbar = read('packages/web/src/features/drawing/components/DrawingToolbar.tsx');
    expect(toolbar).toContain('isSheetDocked(viewportWidth)');
    expect(toolbar).not.toContain('innerWidth');
  });
});

describe('type tokens', () => {
  /** `--<prefix>-*` declarations as `name: value` lines (font families excluded). */
  const declarations = (prefix: string): string[] =>
    tokens
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith(`--${prefix}-`) && !line.startsWith('--font-family-'));

  it('sizes in rem, so text follows the reader’s text size (docs/DESIGN.md Typography)', () => {
    const sizes = declarations('font');
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter((line) => /\dpx\b/.test(line) || !/\drem\b/.test(line))).toEqual([]);
  });

  it('line heights as unitless ratios, so an inheriting box keeps the proportion', () => {
    const lines = declarations('line');
    expect(lines.length).toBeGreaterThan(0);
    expect(
      lines.filter((line) => !/^--line-[\w-]+: (?:\d+(?:\.\d+)?|calc\(\d+ \/ \d+\));$/.test(line)),
    ).toEqual([]);
  });
});

describe('boot splash palette', () => {
  // The splash paints before applyColorTokens publishes `--color-*`, so its refresh key carries the
  // primary pair as literals; they must stay the theme's own.
  it('paints the failed refresh key in the theme primary and primary dark', () => {
    const literal = (name: string) =>
      new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, 'i').exec(tokens)?.[1]?.toLowerCase();
    expect(literal('boot-splash-key-fill')).toBe(colors.primary.toLowerCase());
    expect(literal('boot-splash-key-fill-pressed')).toBe(colors.primaryDark.toLowerCase());
    expect(literal('boot-splash-key-edge')).toBe(colors.primaryDark.toLowerCase());
  });
});
