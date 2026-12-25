/**
 * Contract: every press keeps its content readable and its tier (docs/DESIGN.md「按键」).
 *
 * The table is computed from the working tree (support/pressTable.ts): each scheme in
 * theme/pressColors.ts on every ground it sits on, the action-zone tiers, every colour inside every
 * key (read from the stylesheets and the JSX, so a new child colour, slot or variable joins the table
 * the day it lands; an unclassified row throws), and every call site of a key whose ink is its
 * placement's, on the ground registered below. Any row under its bar fails.
 *
 * `PRESS_TABLE_OUT=<file> vitest run src/__tests__/press.contract.test.ts` also writes the table.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { compare, selectorSpecificity, type Specificity } from '@csstools/selector-specificity';
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { describe, expect, it } from 'vitest';

import { PRESS_KEYS } from '@/components/pressKeys.mjs';
import { pressCustomProperties } from '@/theme/pressColors';

import { jsxContent } from './support/keyContentJsx';
import { buildPressTable, cssFiles, type Placement } from './support/pressTable';

const SRC_DIR = join(import.meta.dirname, '..');
/** Every `<outline-line-style>` keyword (CSS UI 4), used to read the line out of an outline. */
const OUTLINE_LINE_STYLES = new Set([
  'auto',
  'none',
  'dotted',
  'dashed',
  'solid',
  'double',
  'groove',
  'ridge',
  'inset',
  'outset',
]);

/** The specificity of each selector of a list (a selector that does not parse throws). */
const specificities = (selectorList: string): Specificity[] => {
  const found: Specificity[] = [];
  selectorParser((root) => {
    root.each((complex) => {
      found.push(selectorSpecificity(complex));
    });
  }).processSync(selectorList);
  if (found.length === 0) throw new Error(`no selector in ${selectorList}`);
  return found;
};
const highest = (list: Specificity[]): Specificity =>
  list.reduce((best, next) => (compare(next, best) > 0 ? next : best));
const show = ({ a, b, c }: Specificity): string => `${a},${b},${c}`;

/**
 * Where each key that inherits its ink sits, and the ink it inherits there (read from the call
 * site's containers). A new call site fails until it is registered here.
 */
const BODY_INK = 'global.css body';
const IN_HEADER = {
  ground: '--color-background',
  ink: '--color-text',
  why: `HeaderSurface.css .page-header-surface (ScreenHeader); ink from ${BODY_INK}`,
} as const;
const IN_PANEL = {
  ground: '--color-surface',
  ink: '--color-text',
  why: `BottomSheet.css panel surface; ink from ${BODY_INK}`,
} as const;
const ADMIN_PANEL = {
  ground: '--color-surface',
  ink: '--color-text',
  why: `PaperboardPanel.css .paperboard-panel; ink from ${BODY_INK}`,
} as const;

const PAGE_SHEET = {
  ...IN_HEADER,
  why: `BottomSheet.css page-height bottom sheet; ink from ${BODY_INK}`,
} as const;
const ASSISTANT_HEADER = {
  ...IN_HEADER,
  why: `Assistant.css .assistant-window; ink from ${BODY_INK}`,
} as const;

const PLACEMENTS: Readonly<Record<string, Placement>> = {
  'components/BottomSheet.tsx IconButton#1': [PAGE_SHEET, IN_PANEL],
  'components/PanelDialog.tsx IconButton#1': [PAGE_SHEET, IN_PANEL],
  'features/assistant/components/AssistantWindow.tsx IconButton#1': [ASSISTANT_HEADER],
  'features/assistant/components/AssistantWindow.tsx IconButton#2': [ASSISTANT_HEADER],
  'routes/settings/MusicSettingsPage.tsx IconButton#1': [
    { ...IN_PANEL, why: `SettingsPage.css .settings-card; ink from ${BODY_INK}` },
    {
      ground: '--color-warning-a13',
      ink: '--color-text',
      why: `MusicSettingsPage.css selected track's --note-paper; ink from ${BODY_INK}`,
    },
  ],
  'components/ScreenHeader.tsx IconButton#1': [
    IN_HEADER,
    { ...IN_HEADER, ground: '--color-surface', why: 'ScreenHeader.css admin header' },
  ],
  'features/room/components/RoomShell.tsx IconButton#1': [IN_HEADER],
  'features/room/components/RoomShell.tsx IconButton#2': [IN_HEADER],
  'routes/gacha/GachaPage.tsx IconButton#1': [IN_HEADER],
  'routes/gacha/GachaPage.tsx IconButton#2': [IN_HEADER],
  'features/encyclopedia/EncyclopediaRolesHeaderActions.tsx IconButton#1': [IN_HEADER, IN_PANEL],
  'features/encyclopedia/EncyclopediaRolesHeaderActions.tsx IconButton#2': [IN_HEADER, IN_PANEL],
  'games/werewolf/screens/EncyclopediaScreen/EncyclopediaScreen.tsx IconButton#1': [
    IN_HEADER,
    IN_PANEL,
  ],
  'games/werewolf/screens/EncyclopediaScreen/EncyclopediaScreen.tsx IconButton#2': [
    IN_HEADER,
    IN_PANEL,
  ],
  'routes/home/HomePage.tsx IconButton#1': [IN_HEADER],
  'games/werewolf/screens/BoardPickerScreen/BoardPickerScreen.tsx IconButton#1': [
    IN_HEADER,
    IN_PANEL,
  ],
  'games/werewolf/screens/BoardPickerScreen/BoardPickerScreen.tsx IconButton#2': [
    IN_HEADER,
    IN_PANEL,
  ],
  'components/Stepper.tsx IconButton#1': [IN_PANEL, { ...IN_HEADER, why: 'Stepper on page paper' }],
  'components/Stepper.tsx IconButton#2': [IN_PANEL, { ...IN_HEADER, why: 'Stepper on page paper' }],
  'features/room/config/ConfigResetButton.tsx IconButton#1': [IN_HEADER],
  'games/werewolf/screens/ConfigScreen/ConfigScreen.tsx IconButton#1': [
    IN_HEADER,
    {
      ...IN_PANEL,
      why: `PanelHeaderActions in the panel; ink from ${BODY_INK}`,
    },
  ],
  'games/decrypto/room/DecryptoTeamSetup.tsx IconButton#1': [
    {
      ground: '--color-team-a-paper',
      ink: '--color-team-a-ink',
      why: 'DecryptoRoomScreen.css .decrypto-team (--team-tint) / .decrypto-team-move (--team-accent)',
    },
    {
      ground: '--color-team-b-paper',
      ink: '--color-team-b-ink',
      why: 'DecryptoRoomScreen.css .decrypto-team-purple',
    },
  ],
  'games/decrypto/room/DecryptoTaskFrame.tsx IconButton#1': [
    {
      ground: '--color-background',
      ink: '--color-text',
      why: `RoomShell.css .room-workspace (no ground) on the page; DecryptoRoomScreen.css .decrypto-task-head sets no ink; ink from ${BODY_INK}`,
    },
  ],
  'games/toolbox/room/ToolboxRoster.tsx IconButton#1': [
    {
      ground: '--color-background',
      ink: '--color-text-secondary',
      why: 'RoomShell.css .room-workspace (no ground) on the page; ToolboxRoster.css .toolbox-roster-remove',
    },
  ],
  'games/toolbox/config/ToolboxPresetSection.tsx Disclosure#1': [
    {
      ground: '--color-background',
      ink: '--color-text',
      why: `ToolboxIdentityEditor.css .toolbox-identity-saved (page ground inside the panel); ink from ${BODY_INK}`,
    },
  ],
  'games/toolbox/config/ToolboxPresetSection.tsx Disclosure#2': [
    {
      ground: '--color-background',
      ink: '--color-text',
      why: `ToolboxIdentityEditor.css .toolbox-identity-saved (page ground inside the panel); ink from ${BODY_INK}`,
    },
  ],
  'routes/admin/AdminShell.tsx IconButton#1': [
    {
      ground: '--color-surface',
      ink: '--color-text',
      why: `AdminShell.css .admin-workspace-header; ink from ${BODY_INK}`,
    },
  ],
  'routes/admin/pages/UserDetails.tsx IconButton#1': [IN_PANEL],
  'routes/admin/pages/RoomsPage.tsx IconButton#1': [
    {
      ...ADMIN_PANEL,
      why: `PaperboardPanel.css; admin.css .admin-room-actions; ink from ${BODY_INK}`,
    },
  ],
  'routes/admin/pages/RoomsPage.tsx IconButton#2': [
    {
      ...ADMIN_PANEL,
      why: `PaperboardPanel.css; admin.css .admin-room-actions; ink from ${BODY_INK}`,
    },
  ],
  'routes/admin/pages/RoomTimeline.tsx IconButton#1': [
    {
      ground: '--color-surface-hover',
      ink: '--color-text',
      why: `RoomTimeline.css .admin-timeline-row[data-expanded]; ink from ${BODY_INK}`,
    },
    {
      ground: '--color-error-a10',
      ink: '--color-text',
      why: `RoomTimeline.css .admin-timeline-row[data-anomaly][data-expanded]; ink from ${BODY_INK}`,
    },
  ],
  'routes/admin/words/WordCategoryManager.tsx IconButton#1': [IN_PANEL],
  'routes/admin/words/SubmissionItemDrawer.tsx Disclosure#1': [IN_PANEL],
  'routes/admin/components/Charts.tsx Disclosure#1': [
    {
      ...ADMIN_PANEL,
      ink: '--color-text-secondary',
      why: 'PaperboardPanel.css; Charts.css .admin-chart-data-fold',
    },
  ],
  'routes/admin/pages/TrafficPage.tsx Disclosure#1': [
    {
      ...ADMIN_PANEL,
      ink: '--color-text-secondary',
      why: 'PaperboardPanel.css; Charts.css .admin-diagnostics',
    },
  ],
  'routes/admin/pages/D1UsagePage.tsx Disclosure#1': [
    { ...ADMIN_PANEL, why: `Primitives.css .admin-table td in the panel; ink from ${BODY_INK}` },
    {
      ground: '--color-background',
      ink: '--color-text',
      why: 'Primitives.css .admin-table tr:hover td (pointer hover only)',
    },
  ],
  'routes/settings/SettingsPage.tsx IconButton#1': [
    {
      ground: '--color-surface',
      ink: '--color-text',
      why: `SettingsPage.css .settings-card; ink from ${BODY_INK}`,
    },
  ],
  'routes/bench/UiGallery.tsx IconButton#1': [
    { ground: '--color-background', ink: '--color-text', why: 'UiGallery.css .ui-gallery' },
  ],
  'routes/bench/UiGallery.tsx IconButton#2': [
    { ground: '--color-background', ink: '--color-text', why: 'UiGallery.css .ui-gallery' },
  ],
  'routes/bench/UiGallery.tsx Disclosure#1': [
    { ground: '--color-background', ink: '--color-text', why: 'UiGallery.css .ui-gallery' },
  ],
};

/**
 * What a key's base rule paints for each press slot it declares (press.css hands the slot to the
 * private property while pressed): the declaration and the value it must read, the private
 * property over the key's resting one.
 */
const BASE_READS: Readonly<Record<string, { readonly property: string; readonly reads: RegExp }>> =
  {
    '--press-fill': {
      property: 'background-color',
      reads: /^var\(--_press-fill, var\(--rest-fill(, [\w-]+)?\)\)$/,
    },
    '--press-ink': { property: 'color', reads: /^var\(--_press-ink, var\(--rest-ink\)\)$/ },
    '--press-shadow': {
      property: 'box-shadow',
      reads: /^var\(--_press-shadow, var\(--rest-shadow(, [\w-]+)?\)\)$/,
    },
    '--press-opacity': {
      property: 'opacity',
      reads: /^var\(--_press-opacity, var\(--rest-opacity\)\)$/,
    },
    '--press-depth': {
      property: 'translate',
      reads: /calc\([^;]*var\(--rest-lift\) \+ var\(--_press-lift\)\)$/,
    },
  };

/**
 * Per key: the press slots any of its rules declares (a slot set to `initial` switches the press off
 * and asks nothing of the base rule), and its base rules — the bare class, optionally after an
 * element name (`.button`, `a.button`), the only rules allowed to paint (stylelint.config.mjs).
 */
function keyRules(srcRoot: string, keys: readonly string[]) {
  const slots = new Map(keys.map((key) => [key, new Set<string>()]));
  const bases = new Map(keys.map((key) => [key, [] as { where: string; rule: postcss.Rule }[]]));
  for (const file of cssFiles(srcRoot)) {
    postcss.parse(readFileSync(file, 'utf8'), { from: file }).walkRules((rule) => {
      const parent = rule.parent;
      if (parent?.type === 'atrule' && 'name' in parent && parent.name === 'keyframes') return;
      for (const selector of rule.selectors) {
        const compounds: selectorParser.Node[][] = [[]];
        selectorParser((root) => {
          root.first.each((node) => {
            if (node.type === 'combinator') compounds.push([]);
            else compounds.at(-1)?.push(node);
          });
        }).processSync(selector);
        const subject = compounds.at(-1) ?? [];
        const subjectClasses = subject.flatMap((node) =>
          node.type === 'class' ? [node.value] : [],
        );
        const isBase =
          compounds.length === 1 &&
          subjectClasses.length === 1 &&
          subject.every(
            (node, index) => node.type === 'class' || (node.type === 'tag' && index === 0),
          );
        for (const key of keys) {
          if (!subjectClasses.includes(key)) continue;
          rule.each((node) => {
            if (node.type === 'decl' && node.prop in BASE_READS && node.value !== 'initial')
              slots.get(key)?.add(node.prop);
          });
          if (isBase && subjectClasses[0] === key)
            bases.get(key)?.push({
              where: `${relative(srcRoot, file)}:${rule.source?.start?.line ?? 0}`,
              rule,
            });
        }
      }
    });
  }
  return { slots, bases };
}

describe('press contract', () => {
  const table = buildPressTable(SRC_DIR, PRESS_KEYS, PLACEMENTS);

  it('follows class aliases through cycles without treating property names as bindings', ({
    onTestFinished,
  }) => {
    const root = mkdtempSync(join(tmpdir(), 'press-classes-'));
    onTestFinished(() => rmSync(root, { recursive: true }));
    writeFileSync(
      join(root, 'Probe.tsx'),
      `const tone = 'unrelated';
       const ledger = sections.ledger;
       const first = ledger ? second : 'quiet';
       const second = active ? first : 'bold';
       const view = <button className="key"><span className={props.tone ?? first} /></button>;`,
    );
    const content = jsxContent(root, ['key']).get('key');
    expect(new Set(content?.keys())).toEqual(new Set(['quiet', 'bold']));
  });

  it('keeps every pressed fill, ink, grey, tier and content colour at its bar', () => {
    const out = process.env.PRESS_TABLE_OUT;
    if (out !== undefined && out !== '') writeFileSync(out, `${table.markdown}\n`);
    expect(table.failures).toEqual([]);
  });

  it('paints every press slot a key declares in its base rule', () => {
    // The other half of the Stylelint lock (which keeps every non-base rule from painting): a base
    // rule that paints a fixed value instead of reading the press (`background-color:
    // var(--color-surface)` under a --press-fill) would leave the key without its pressed look.
    const { slots, bases } = keyRules(SRC_DIR, PRESS_KEYS);
    const failures: string[] = [];
    for (const key of PRESS_KEYS) {
      const declared = [...(slots.get(key) ?? [])];
      const keyBases = bases.get(key) ?? [];
      if (declared.length === 0) failures.push(`.${key}: declares no press slot`);
      if (keyBases.length === 0) failures.push(`.${key}: has no base rule`);
      for (const slot of declared) {
        const { property, reads } = BASE_READS[slot] ?? {};
        if (property === undefined || reads === undefined) throw new Error(`unknown slot ${slot}`);
        const painted = keyBases.flatMap(({ where, rule }) =>
          rule.nodes.flatMap((node) =>
            node.type === 'decl' && node.prop === property ? [{ where, value: node.value }] : [],
          ),
        );
        if (painted.length === 0)
          failures.push(`.${key}: declares ${slot} but no base rule sets ${property}`);
        for (const { where, value } of painted)
          if (!reads.test(value))
            failures.push(
              `${where} .${key} { ${property}: ${value} } does not read ${slot}'s press`,
            );
      }
    }
    expect(failures).toEqual([]);
  });

  it('lets no disabled or busy key take a press or a hover', () => {
    // press.css's header: native disabled (and everything a disabled fieldset freezes) and a busy
    // key swallow presses. Every :active and :hover compound of the sheet excludes at least those,
    // so no variant (the opacity one, the face one, the forced-colours ring) drifts. The fieldset
    // exclusion is spelt one way only, inside :where(): it adds no specificity, so an exclusion
    // never decides which rule wins (a bare `fieldset:disabled *` raised the forced-colours ring of
    // a selected, focused, pressed key over global.css's CanvasText focus ring), and as the sole
    // argument of its own :not(), out of the build's `:-webkit-any()` lowering (next test).
    const busy = "[aria-busy='true'][aria-disabled='true']";
    const frozen = ':where(fieldset:disabled :not(a[href]))';
    const required = [':disabled', frozen, busy];
    const sheet = join(SRC_DIR, 'components/press.css');
    const failures: string[] = [];
    let states = 0;
    postcss.parse(readFileSync(sheet, 'utf8'), { from: sheet }).walkRules((rule) => {
      for (const selector of rule.selectors) {
        selectorParser((root) => {
          root.walkPseudos((pseudo) => {
            if (pseudo.value !== ':active' && pseudo.value !== ':hover') return;
            states += 1;
            const compound: selectorParser.Node[] = [];
            let before = pseudo.prev();
            while (before !== undefined && before.type !== 'combinator') {
              compound.push(before);
              before = before.prev();
            }
            let after = pseudo.next();
            while (after !== undefined && after.type !== 'combinator') {
              compound.push(after);
              after = after.next();
            }
            const alone = compound.some(
              (node) =>
                node.type === 'pseudo' &&
                node.value === ':not' &&
                node.nodes.length === 1 &&
                node.nodes[0]?.toString().trim() === frozen,
            );
            if (!alone)
              failures.push(
                `press.css:${rule.source?.start?.line ?? 0} ${selector.replace(/\s+/g, ' ')} does not write ${frozen} as its own :not()`,
              );
            const excluded = compound.flatMap((node) =>
              node.type === 'pseudo' && node.value === ':not'
                ? node.nodes.map((inner) => inner.toString().trim())
                : [],
            );
            // Excluding every aria-disabled key (the forced-colours ring) also excludes a busy one.
            const missing = required.filter(
              (item) =>
                !excluded.includes(item) &&
                !(item === busy && excluded.includes("[aria-disabled='true']")),
            );
            if (missing.length > 0)
              failures.push(
                `press.css:${rule.source?.start?.line ?? 0} ${selector.replace(/\s+/g, ' ')} lets ${missing.join(', ')} through`,
              );
            const respelt = excluded.filter((item) => item.includes('fieldset') && item !== frozen);
            if (respelt.length > 0)
              failures.push(
                `press.css:${rule.source?.start?.line ?? 0} ${selector.replace(/\s+/g, ' ')} spells the fieldset exclusion ${respelt.join(', ')}, not ${frozen}`,
              );
          });
        }).processSync(selector);
      }
    });
    expect(states).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });

  it('nests no complex selector in a selector list the build lowers to :-webkit-any()', () => {
    // The build targets browsers without selector lists in :not() and :is() (vite.config.ts
    // build.target), so Lightning CSS repeats such a rule with `:-webkit-any()` and `:-moz-any()`.
    // A bare complex argument makes that copy invalid and it is dropped, but one nested in :where()
    // or :is() parses and then matches nothing: `:not(:-webkit-any(:disabled,
    // :where(fieldset:disabled *)))` took a press on every label of a disabled fieldset. A complex
    // selector inside :where() or :is() goes in a :not(), :is() or :where() of its own.
    const failures: string[] = [];
    for (const file of cssFiles(SRC_DIR)) {
      postcss.parse(readFileSync(file, 'utf8'), { from: file }).walkRules((rule) => {
        for (const selector of rule.selectors) {
          selectorParser((root) => {
            root.walkPseudos((list) => {
              if (list.value !== ':not' && list.value !== ':is') return;
              if (list.nodes.length < 2) return;
              list.walkPseudos((nested) => {
                if (nested.value !== ':where' && nested.value !== ':is') return;
                if (!nested.nodes.some((inner) => inner.some((node) => node.type === 'combinator')))
                  return;
                failures.push(
                  `${relative(SRC_DIR, file)}:${rule.source?.start?.line ?? 0} ${list.toString().replace(/\s+/g, ' ')} lists ${nested.toString().trim()}`,
                );
              });
            });
          }).processSync(selector);
        }
      });
    }
    expect(failures).toEqual([]);
  });

  it('moves a key only when motion is allowed', () => {
    // Reduced motion keeps the pressed colour and drops the movement (docs/DESIGN.md「按键」):
    // every private property a key's movement reads (its `translate`, and the duration in the
    // translate entry of its `transition`) is written by press.css only under
    // `prefers-reduced-motion: no-preference`, so under `reduce` it keeps its registered 0.
    const sheet = join(SRC_DIR, 'components/press.css');
    const spatial = new Set<string>();
    for (const file of cssFiles(SRC_DIR)) {
      postcss.parse(readFileSync(file, 'utf8'), { from: file }).walkDecls((decl) => {
        const moving =
          decl.prop === 'translate'
            ? [decl.value]
            : decl.prop === 'transition'
              ? postcss.list.comma(decl.value).filter((entry) => /^translate\s/.test(entry))
              : [];
        for (const value of moving)
          for (const [, name] of value.matchAll(/var\((--_press-[\w-]+)/g))
            if (name !== undefined) spatial.add(name);
      });
    }
    expect([...spatial].sort()).toEqual(['--_press-lift', '--_press-motion']);
    const root = postcss.parse(readFileSync(sheet, 'utf8'), { from: sheet });
    const allowed = new Set<postcss.Declaration>();
    root.walkAtRules('media', (media) => {
      const params = media.params;
      if (
        /\(\s*prefers-reduced-motion:\s*no-preference\s*\)/.test(params) &&
        !/\bnot\b/.test(params)
      )
        media.walkDecls((decl) => {
          allowed.add(decl);
        });
    });
    const unguarded: string[] = [];
    root.walkDecls((decl) => {
      if (spatial.has(decl.prop) && decl.value !== 'initial' && !allowed.has(decl))
        unguarded.push(`press.css:${decl.source?.start?.line ?? 0} ${decl.prop}: ${decl.value}`);
    });
    expect(unguarded).toEqual([]);
  });

  it('lifts a key under a hovering pointer only where the pointer can hover', () => {
    // A touch screen keeps :hover on the last tapped element (sticky hover): a lift written outside
    // `(hover: hover)` would leave a tapped key floating (docs/DESIGN.md「按键」).
    const sheet = join(SRC_DIR, 'components/press.css');
    const root = postcss.parse(readFileSync(sheet, 'utf8'), { from: sheet });
    const hovering: string[] = [];
    const unguarded: string[] = [];
    root.walkRules((rule) => {
      if (!rule.selectors.some((selector) => selector.includes(':hover'))) return;
      hovering.push(rule.selector);
      let parent = rule.parent;
      let guarded = false;
      while (parent !== undefined && parent.type !== 'root') {
        if (
          parent instanceof postcss.AtRule &&
          parent.name === 'media' &&
          /\(\s*hover:\s*hover\s*\)/.test(parent.params) &&
          !/\bnot\b/.test(parent.params)
        )
          guarded = true;
        parent = parent.parent;
      }
      if (!guarded)
        unguarded.push(
          `press.css:${rule.source?.start?.line ?? 0} ${rule.selector.replace(/\s+/g, ' ')}`,
        );
    });
    expect(hovering.length).toBeGreaterThan(0);
    expect(unguarded).toEqual([]);
  });

  it('publishes no scheme token under the name of a per-key slot', () => {
    // A slot press.css registers with `inherits: false` never reads :root, so a published token of
    // the same name would never reach a key (the grey steps took `--press-grey-*` for this reason).
    const sheet = readFileSync(join(SRC_DIR, 'components/press.css'), 'utf8');
    const slots = [...sheet.matchAll(/@property (--press-[\w-]+) \{[^}]*inherits: false/g)].map(
      (match) => match[1],
    );
    expect(slots).toContain('--press-fill');
    const published = Object.keys(pressCustomProperties());
    expect(published.length).toBeGreaterThan(0);
    expect(published.filter((name) => slots.includes(name))).toEqual([]);
  });
  it('lets no focus ring outrank the forced-colours focused-and-pressed ring', () => {
    // press.css doubles a focused, held key's ring so focus, press and both differ under forced
    // colours. A component focus rule that sets the ring's shape at a higher specificity silently
    // undoes it for that key (a toast's close key, led by the host class, did), so every
    // :focus-visible rule that sets outline geometry stays below the doubled ring.
    const pressSheet = join(SRC_DIR, 'components/press.css');
    let doubled: Specificity | undefined;
    postcss.parse(readFileSync(pressSheet, 'utf8'), { from: pressSheet }).walkRules((rule) => {
      if (
        rule.some(
          (node) =>
            node.type === 'decl' && node.prop === 'outline-style' && node.value === 'double',
        )
      )
        doubled = highest(specificities(rule.selector));
    });
    if (doubled === undefined) throw new Error('press.css has no doubled focused-and-pressed ring');
    const ring = doubled;
    const geometry = new Set(['outline', 'outline-style', 'outline-width', 'outline-offset']);
    const failures: string[] = [];
    for (const file of cssFiles(SRC_DIR)) {
      if (file === pressSheet) continue;
      postcss.parse(readFileSync(file, 'utf8'), { from: file }).walkRules((rule) => {
        if (!rule.selector.includes(':focus-visible')) return;
        if (!rule.some((node) => node.type === 'decl' && geometry.has(node.prop))) return;
        for (const selector of rule.selectors) {
          if (!selector.includes(':focus-visible')) continue;
          const [own] = specificities(selector);
          if (own === undefined) throw new Error(`no selector in ${selector}`);
          if (compare(own, ring) >= 0)
            failures.push(
              `${relative(SRC_DIR, file)}:${rule.source?.start?.line ?? 0} ${selector.replace(/\s+/g, ' ')} (${show(own)}) >= (${show(ring)})`,
            );
        }
      });
    }
    expect(failures).toEqual([]);
  });

  it('tells the forced-colours press apart by a dotted line no other edge draws', () => {
    // Under forced colours focus is solid, press dotted and both double. A dashed edge is a rest
    // look (an empty seat, a used number key), so a dashed press would read as that key at rest:
    // the press ring is dotted, and no other stylesheet draws a dotted line or a focus ring in
    // any line but solid.
    const pressSheet = join(SRC_DIR, 'components/press.css');
    const pressRings: string[] = [];
    postcss.parse(readFileSync(pressSheet, 'utf8'), { from: pressSheet }).walkRules((rule) => {
      if (rule.parent?.type !== 'atrule' || !rule.selector.includes(':active')) return;
      if (rule.selector.includes(':focus-visible')) return;
      rule.walkDecls('outline', (decl) => {
        pressRings.push(decl.value);
      });
    });
    expect(pressRings).toEqual(['var(--border-width-thick) dotted Highlight']);
    const failures: string[] = [];
    for (const file of cssFiles(SRC_DIR)) {
      if (file === pressSheet) continue;
      postcss.parse(readFileSync(file, 'utf8'), { from: file }).walkDecls((decl) => {
        const where = `${relative(SRC_DIR, file)}:${decl.source?.start?.line ?? 0}`;
        if (/\bdotted\b/.test(decl.value)) failures.push(`${where} ${decl.prop}: ${decl.value}`);
        const rule = decl.parent;
        if (
          rule?.type === 'rule' &&
          rule.selector.includes(':focus-visible') &&
          (decl.prop === 'outline' || decl.prop === 'outline-style') &&
          decl.value
            .split(/\s+/)
            .filter((word) => OUTLINE_LINE_STYLES.has(word))
            .join(' ') !== 'solid'
        )
          failures.push(
            `${where} ${rule.selector.replace(/\s+/g, ' ')} ${decl.prop}: ${decl.value}`,
          );
      });
    }
    expect(failures).toEqual([]);
  });
});
