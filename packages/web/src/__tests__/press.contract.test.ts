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
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { describe, expect, it } from 'vitest';

import { PRESS_KEYS } from '@/components/pressKeys.mjs';
import { applyPressTokens } from '@/theme/pressColors';

import { buildPressTable, cssFiles, type Placement } from './support/pressTable';

const SRC_DIR = join(import.meta.dirname, '..');

/**
 * Where each key that inherits its ink sits, and the ink it inherits there (read from the call
 * site's containers). A new call site fails until it is registered here.
 */
const BODY_INK = 'global.css body';
const IN_HEADER = {
  ground: '--color-surface',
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

const PLACEMENTS: Readonly<Record<string, Placement>> = {
  'features/room/config/ConfigResetButton.tsx IconButton#1': [
    IN_HEADER,
    {
      ...IN_PANEL,
      why: `GameConfigPage.css .game-config-dialog-tools in the panel; ink from ${BODY_INK}`,
    },
  ],
  'games/werewolf/screens/ConfigScreen/ConfigScreen.tsx IconButton#1': [
    IN_HEADER,
    {
      ...IN_PANEL,
      why: `ConfigScreen.css .config-dialog-tools in the panel; ink from ${BODY_INK}`,
    },
  ],
  'games/decrypto/room/DecryptoTeamSetup.tsx IconButton#1': [
    {
      ground: '--color-primary-a8-on-surface',
      ink: '--color-primary',
      why: 'DecryptoRoomScreen.css .decrypto-team (--team-tint) / .decrypto-team-move (--team-accent)',
    },
    {
      ground: '--color-hand-host-paper',
      ink: '--color-hand-host-ink',
      why: 'DecryptoRoomScreen.css .decrypto-team-purple',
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
 * element name (`.button`, `a.home-card`), the only rules allowed to paint (stylelint.config.mjs).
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

  it('publishes no scheme token under the name of a per-key slot', () => {
    // A slot press.css registers with `inherits: false` never reads :root, so a published token of
    // the same name would never reach a key (the grey steps took `--press-grey-*` for this reason).
    const sheet = readFileSync(join(SRC_DIR, 'components/press.css'), 'utf8');
    const slots = [...sheet.matchAll(/@property (--press-[\w-]+) \{[^}]*inherits: false/g)].map(
      (match) => match[1],
    );
    expect(slots).toContain('--press-fill');
    const root = document.createElement('div');
    applyPressTokens(root);
    const published = Array.from(root.style, (name) => name);
    expect(published.length).toBeGreaterThan(0);
    expect(published.filter((name) => slots.includes(name))).toEqual([]);
  });
});
