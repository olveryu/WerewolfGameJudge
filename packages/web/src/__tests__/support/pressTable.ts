/**
 * The pressed-look table (docs/DESIGN.md「按键」), computed from the working tree: theme/pressColors.ts
 * for every scheme, the stylesheets for what each key names, and the JSX (keyContentJsx.ts) for what
 * sits inside each key. press.contract.test.ts fails on any row listed in `failures`; with
 * `PRESS_TABLE_OUT=<file>` it also writes the table as Markdown.
 *
 * Four tables:
 * 1. Schemes: every scheme's resting and pressed fill on each ground it sits on, the step (ΔE2000
 *    from the fill shown when touched, deeper on a light ground, lighter on a dark stage, or no
 *    step under a tier above), the pressed ink and the grey steps at AA.
 * 2. Tiers: the action zone's tiers at rest and pressed stay below the tier above and 1.2:1 apart.
 * 3. Content: every colour inside a key (color / fill / stroke) at rest and pressed on every
 *    pressed fill its key names, classified; an unclassified row throws.
 * 4. Inherited ink: every call site of a key whose ink is its placement's, on its registered ground.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import postcss, { type Declaration, type Rule } from 'postcss';
import selectorParser from 'postcss-selector-parser';
import ts from 'typescript';

import { colorCustomProperties, colors } from '@/theme/colors';
import { colorDifference, contrast, flatten, luminance, parseColor } from '@/theme/colorUtils';
import { applyPressTokens, PRESS_SCHEMES, pressLook, TIER_SEPARATION } from '@/theme/pressColors';

import { jsxContent } from './keyContentJsx';

const BODY_TEXT = 4.5;
const LARGE_OR_GRAPHIC = 3;
/** A step is unneeded only when the resting ink clears the bar with room for 8-bit compositing. */
const AA_ROUNDING_MARGIN = 0.1;
const MIN_STEP_DELTA_E = 3;
/** Above this luminance a ground is light: a press darkens it (M3 state layer); below, lightens. */
const LIGHT_GROUND_LUMINANCE = 0.18;

type SchemeName = keyof typeof PRESS_SCHEMES;
const isScheme = (name: string): name is SchemeName => Object.hasOwn(PRESS_SCHEMES, name);
const scheme = (name: string): (typeof PRESS_SCHEMES)[SchemeName] => {
  if (!isScheme(name)) throw new Error(`press table: unknown scheme ${name}`);
  return PRESS_SCHEMES[name];
};
const backdropsOf = (name: SchemeName): readonly string[] => {
  const spec = PRESS_SCHEMES[name];
  return 'backdrops' in spec ? spec.backdrops : [colors.surface];
};
const fmt = (n: number): string => n.toFixed(2);
const upper = (c: string): string => c.toUpperCase();

/** Every `--color-*` / `--press-*` the app publishes, read from the publishers themselves. */
function publishedTokens(): ReadonlyMap<string, string> {
  const root = document.createElement('div');
  applyPressTokens(root);
  const out = new Map<string, string>(Object.entries(colorCustomProperties()));
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i);
    out.set(name, root.style.getPropertyValue(name).trim());
  }
  return out;
}

interface Css {
  readonly file: string;
  readonly root: postcss.Root;
}

/** Every stylesheet under `dir`, tests excluded. */
export function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : cssFiles(full);
    return entry.name.endsWith('.css') ? [full] : [];
  });
}

/** A selector's compounds split at top-level combinators: the classes each names (also in :is/:where). */
function compoundsOf(selector: string): string[][] {
  const out: string[][] = [[]];
  selectorParser((root) => {
    const first = root.first;
    first.each((node) => {
      const current = out.at(-1);
      if (current === undefined) throw new Error('press table: no compound');
      if (node.type === 'combinator') out.push([]);
      else if (node.type === 'class') current.push(node.value);
      else if (node.type === 'pseudo' && /^:(is|where)$/.test(node.value))
        node.walkClasses((c) => {
          current.push(c.value);
        });
      else if (node.type === 'pseudo' && node.value.startsWith('::')) current.push('::');
    });
  }).processSync(selector);
  return out;
}

/** `var(--name)` → `--name`; anything else → undefined. */
const varName = (value: string): string | undefined => /^var\((--[\w-]+)\)$/.exec(value)?.[1];
/** `var(--_press-<family>-ink, var(--rest))` → { family, rest }. */
const pressRead = (value: string): { family: string; rest: string } | undefined => {
  const m = /^var\(--_press-([\w]+)-ink,\s*var\((--[\w-]+)\)\)$/.exec(value);
  return m?.[1] === undefined || m[2] === undefined ? undefined : { family: m[1], rest: m[2] };
};

/** The six colour families a child reads by name (press.css `--_press-<family>-ink`). */
const FAMILY_TOKEN: Readonly<Record<string, string>> = {
  muted: '--color-text-muted',
  secondary: '--color-text-secondary',
  primary: '--color-primary',
  warning: '--color-warning',
  success: '--color-success',
  error: '--color-error',
};
const FAMILY_OF_TOKEN = new Map(Object.entries(FAMILY_TOKEN).map(([f, t]) => [t, f]));
/** What press.css hands each named family while pressed (the greys come from the key). */
const FAMILY_PRESSED: Readonly<Record<string, string>> = {
  primary: '--color-primary-dark',
  warning: '--color-warning-text',
  success: '--color-success-text',
  error: '--color-error-text',
  text: '--color-text',
};

/** Large type (decrypto digits): 3:1 content. */
const LARGE = /decrypto-key-number|decrypto-cell(?![\w-])/;
const NON_TEXT = /icon|chevron|marker|indicator|mark|check|lock|dot|spinner|svg/;
/** Classes NON_TEXT's names would call graphics that hold words (`.decrypto-mark` reads「✓ 解对」). */
const TEXT_DESPITE_NAME: ReadonlySet<string> = new Set(['decrypto-mark']);

/**
 * The keys whose ink is their placement's (a scheme with `inkFrom: 'placement'`): the component, the
 * variant that selects the scheme (`data-variant={variant}`), the key class and the scheme.
 */
const PLACEMENT_KEYS = [
  { component: 'Disclosure', variant: 'plain', key: 'disclosure-summary', scheme: 'clear-inherit' },
  {
    component: 'IconButton',
    variant: 'plain',
    key: 'icon-button',
    scheme: 'clear-hoverable-inherit',
  },
] as const satisfies readonly {
  component: string;
  variant: string;
  key: string;
  scheme: SchemeName;
}[];

/** Every JSX call site of a PLACEMENT_KEYS component with its placement variant (tests excluded). */
function placementCallSites(srcRoot: string): PlacementSite[] {
  const sites: PlacementSite[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') walk(full);
        continue;
      }
      if (!entry.name.endsWith('.tsx') || entry.name.endsWith('.test.tsx')) continue;
      const ordinals = new Map<string, number>();
      const sf = ts.createSourceFile(
        full,
        readFileSync(full, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      const visit = (node: ts.Node): void => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText();
          for (const entryKey of PLACEMENT_KEYS) {
            if (tag !== entryKey.component) continue;
            const variant = node.attributes.properties.find(
              (a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === 'variant',
            );
            if (variant?.initializer === undefined) continue;
            if (!ts.isStringLiteral(variant.initializer))
              throw new Error(
                `${relative(srcRoot, full)}: ${tag} variant must be a literal to place its ink`,
              );
            if (variant.initializer.text !== entryKey.variant) continue;
            const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
            const nth = (ordinals.get(tag) ?? 0) + 1;
            ordinals.set(tag, nth);
            const file = relative(srcRoot, full);
            sites.push({
              site: `${file} ${tag}#${String(nth)}`,
              line: `${file}:${String(line)}`,
              key: entryKey.key,
              scheme: entryKey.scheme,
            });
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
  };
  walk(srcRoot);
  return sites;
}

export interface PlacementSite {
  /**
   * The call site's registry id: its file (relative to src) and its ordinal among that file's
   * placement-variant uses of the component (`routes/settings/SettingsPage.tsx IconButton#1`), so
   * an edit elsewhere in the file never moves it.
   */
  readonly site: string;
  /** `file:line`, for the table. */
  readonly line: string;
  readonly key: string;
  readonly scheme: SchemeName;
}

/** One place a call site renders: the opaque ground under the key and the ink it inherits there. */
export interface PlacementLook {
  readonly ground: string;
  readonly ink: string;
  /** The container rules that decide the ground and the ink (`file:line`). */
  readonly why: string;
}

/** A registered call site: every place it renders (a screen that is also a dialog has two). */
export type Placement = readonly [PlacementLook, ...PlacementLook[]];

export interface PressTable {
  readonly markdown: string;
  readonly failures: readonly string[];
  /** Call sites of keys whose ink is the placement's (scheme `inkFrom: 'placement'`). */
  readonly placementSites: readonly PlacementSite[];
}

export function buildPressTable(
  srcRoot: string,
  keys: readonly string[],
  placements: Readonly<Record<string, Placement>>,
): PressTable {
  const tokens = publishedTokens();
  const token = (name: string): string => {
    const value = tokens.get(name);
    if (value === undefined) throw new Error(`press table: ${name} is not a published token`);
    return value;
  };
  const failures: string[] = [];
  const out: string[] = [];

  // ── 1. Schemes ─────────────────────────────────────────────────────────────────────────
  out.push(
    '## 方案：按前 → 按下（每个所在底面）',
    '',
    '| 方案 | 按下字色 | 按下灰字 muted / secondary | 按前 → 按下、ΔE2000、按下字对比度 |',
    '|---|---|---|---|',
  );
  for (const name of Object.keys(PRESS_SCHEMES)) {
    if (!isScheme(name)) continue;
    const spec = PRESS_SCHEMES[name];
    const look = pressLook(spec);
    const held = 'below' in spec;
    const minInk = 'content' in spec && spec.content === 'icon' ? LARGE_OR_GRAPHIC : BODY_TEXT;
    const fromPlacement = 'inkFrom' in spec;
    const cells = backdropsOf(name).map((ground) => {
      const before = flatten(look.before, ground);
      const pressed = flatten(look.pressed, ground);
      const step = colorDifference(before, pressed);
      const deeper =
        luminance(ground) > LIGHT_GROUND_LUMINANCE
          ? luminance(pressed) < luminance(before)
          : luminance(pressed) > luminance(before);
      const issues: string[] = [];
      if (held && upper(before) !== upper(pressed)) issues.push('held fill moved');
      if (!held && !deeper) issues.push('no deeper');
      if (!held && step < MIN_STEP_DELTA_E) issues.push(`ΔE<${MIN_STEP_DELTA_E}`);
      const inkContrast = contrast(look.pressedInk, pressed);
      if (!fromPlacement && inkContrast < minInk) issues.push(`ink<${minInk}`);
      if (
        spec.ink !== look.pressedInk &&
        backdropsOf(name).every(
          (b) => contrast(spec.ink, flatten(look.pressed, b)) >= minInk + AA_ROUNDING_MARGIN,
        )
      )
        issues.push('unneeded ink step');
      if (look.greys !== undefined) {
        for (const grey of [look.greys.muted, look.greys.secondary])
          if (contrast(grey, pressed) < BODY_TEXT) issues.push('grey<4.5');
      }
      for (const issue of issues) failures.push(`scheme ${name} on ${ground}: ${issue}`);
      return `${upper(before)}→${upper(pressed)} ${held ? '底色不变（按下＝阴影＋下沉）' : `ΔE ${fmt(step)}`} ink ${fromPlacement ? '（跟放置处，见表 4）' : fmt(inkContrast)}${issues.length > 0 ? ` ⚠ ${issues.join(', ')}` : ''}`;
    });
    const short = (c: string): string =>
      c === colors.textMuted
        ? 'muted'
        : c === colors.textSecondary
          ? 'secondary'
          : c === colors.text
            ? 'text'
            : c;
    out.push(
      `| ${name} | ${look.pressedInk === spec.ink ? '同静止' : upper(look.pressedInk)} | ${look.greys === undefined ? '—' : `${short(look.greys.muted)} / ${short(look.greys.secondary)}`} | ${cells.join('<br>')} |`,
    );
  }

  // ── 2. Tiers ───────────────────────────────────────────────────────────────────────────
  /** The action zone (RoomActionZone): awaited, emphasized, decline/available, irrevocable, lookups. */
  const TIERS: readonly (readonly [string, SchemeName, SchemeName | undefined])[] = [
    ['主键 awaited', 'primary', undefined],
    ['中档 emphasized', 'soft', 'primary'],
    ['次键 decline/available', 'secondary', 'soft'],
    ['红描边 不可撤销', 'surface-error', 'soft'],
    ['查阅栏 ghost', 'surface-primary', 'secondary'],
  ];
  const restOf = (name: SchemeName): string => {
    const spec = PRESS_SCHEMES[name];
    return 'rest' in spec ? spec.rest : flatten(pressLook(spec).before, colors.surface);
  };
  out.push(
    '',
    '## 层级：行动区各档（行动区白底）',
    '',
    '| 档 | 方案 | 静止底 | 按下底 | 对白底 静止→按下 | 与上一档静止底 |',
    '|---|---|---|---|---|---|',
  );
  for (const [label, name, above] of TIERS) {
    const rest = restOf(name);
    const pressed = flatten(pressLook(PRESS_SCHEMES[name]).pressed, colors.surface);
    let vsAbove = '—';
    if (above !== undefined) {
      const aboveRest = restOf(above);
      const sepRest = contrast(rest, aboveRest);
      const sepPressed = contrast(pressed, aboveRest);
      const weight = (c: string): number => contrast(c, colors.surface);
      const issues: string[] = [];
      if (!(weight(rest) <= weight(aboveRest) && weight(pressed) < weight(aboveRest)))
        issues.push('outweighs the tier above');
      if (sepRest < TIER_SEPARATION) issues.push(`rest <${TIER_SEPARATION}:1 from the tier above`);
      if (sepPressed < TIER_SEPARATION)
        issues.push(`pressed <${TIER_SEPARATION}:1 from the tier above`);
      for (const issue of issues) failures.push(`tier ${name}: ${issue}`);
      vsAbove = `${above}：静止 ${sepRest.toFixed(3)}:1，按下 ${sepPressed.toFixed(3)}:1${issues.length > 0 ? ` ⚠ ${issues.join(', ')}` : ''}`;
    }
    out.push(
      `| ${label} | ${name} | ${upper(rest)} | ${upper(pressed)} | ${fmt(contrast(rest, colors.surface))}→${fmt(contrast(pressed, colors.surface))} | ${vsAbove} |`,
    );
  }

  // ── 3. Content inside keys ─────────────────────────────────────────────────────────────
  const sheets: Css[] = cssFiles(srcRoot).map((file) => ({
    file,
    root: postcss.parse(readFileSync(file, 'utf8'), { from: file }),
  }));
  const at = (sheet: Css, node: postcss.Node): string =>
    `${relative(srcRoot, sheet.file)}:${node.source?.start?.line ?? 0}`;
  const styleRules = (sheet: Css): Rule[] => {
    const rules: Rule[] = [];
    sheet.root.walkRules((rule) => {
      const parent = rule.parent;
      if (parent?.type === 'atrule' && 'name' in parent && parent.name === 'keyframes') return;
      rules.push(rule);
    });
    return rules;
  };

  /** Scheme names a value reaches: `var(--press-<scheme>-fill|ink|…)`, directly or through a variable. */
  const schemeRefs = new Map<string, Set<SchemeName>>();
  const directSchemes = (value: string): SchemeName[] => {
    const found: SchemeName[] = [];
    for (const m of value.matchAll(/var\(--press-([\w-]+)-(?:fill|ink)\)/g)) {
      if (m[1] !== undefined && isScheme(m[1])) found.push(m[1]);
    }
    for (const m of value.matchAll(/var\(--press-([\w-]+)-(?:muted|secondary)-grey\)/g)) {
      if (m[1] !== undefined && isScheme(m[1])) found.push(m[1]);
    }
    return found;
  };
  for (const sheet of sheets) {
    for (const rule of styleRules(sheet)) {
      rule.walkDecls((decl) => {
        if (!decl.prop.startsWith('--') || decl.prop.startsWith('--press-')) return;
        const found = directSchemes(decl.value);
        if (found.length === 0) return;
        const set = schemeRefs.get(decl.prop) ?? new Set<SchemeName>();
        for (const s of found) set.add(s);
        schemeRefs.set(decl.prop, set);
      });
    }
  }
  const schemesIn = (value: string): SchemeName[] => [
    ...directSchemes(value),
    ...[...value.matchAll(/var\((--[\w-]+)\)/g)].flatMap((m) =>
      m[1] === undefined ? [] : [...(schemeRefs.get(m[1]) ?? [])],
    ),
  ];

  /** Per key: the schemes its rules name for its fill, and the grey steps it names. */
  const keySchemes = new Map(keys.map((k) => [k, new Set<SchemeName>()]));
  const keyGreys = new Map(
    keys.map((k) => [k, { muted: new Set<SchemeName>(), secondary: new Set<SchemeName>() }]),
  );
  for (const sheet of sheets) {
    for (const rule of styleRules(sheet)) {
      for (const selector of rule.selectors) {
        const subject = compoundsOf(selector).at(-1) ?? [];
        for (const key of keys) {
          if (!subject.includes(key)) continue;
          const named = (prop: string): SchemeName[] =>
            rule.nodes.flatMap((n) =>
              n.type === 'decl' && n.prop === prop ? schemesIn(n.value) : [],
            );
          const fills = named('--press-fill');
          const inks = named('--press-ink');
          if (fills.length > 0 && inks.length > 0 && fills.join() !== inks.join())
            failures.push(
              `${at(sheet, rule)} ${selector}: --press-fill names ${fills.join()} but --press-ink names ${inks.join()}`,
            );
          rule.each((node) => {
            if (node.type !== 'decl') return;
            if (node.prop === '--press-fill')
              for (const s of schemesIn(node.value)) keySchemes.get(key)?.add(s);
            if (node.prop === '--press-grey-muted')
              for (const s of schemesIn(node.value)) keyGreys.get(key)?.muted.add(s);
            if (node.prop === '--press-grey-secondary')
              for (const s of schemesIn(node.value)) keyGreys.get(key)?.secondary.add(s);
          });
        }
      }
    }
  }

  /** Every declaration of an indirect colour variable, with the `--press-tone-ink` beside it. */
  interface ToneContext {
    readonly where: string;
    readonly selector: string;
    readonly rest: string;
    readonly pressed: string | undefined;
  }
  const toneContexts = (name: string): ToneContext[] => {
    const found: ToneContext[] = [];
    for (const sheet of sheets) {
      for (const rule of styleRules(sheet)) {
        rule.each((node) => {
          if (node.type !== 'decl' || node.prop !== name) return;
          const rest = varName(node.value);
          if (rest === undefined)
            throw new Error(`${at(sheet, node)}: ${name} is not a single var() (${node.value})`);
          let pressed: string | undefined;
          rule.each((sibling) => {
            if (sibling.type === 'decl' && sibling.prop === '--press-tone-ink')
              pressed = sibling.value === 'initial' ? undefined : varName(sibling.value);
          });
          found.push({ where: at(sheet, node), selector: rule.selector, rest, pressed });
        });
      }
    }
    if (found.length === 0) throw new Error(`press table: ${name} is never declared`);
    return found;
  };
  /** A variable resolved to the colour tokens it can hold (following variables through). */
  const resolveRest = (name: string): ToneContext[] =>
    toneContexts(name).flatMap((ctx) =>
      ctx.rest.startsWith('--color-')
        ? [ctx]
        : resolveRest(ctx.rest).map((inner) => ({
            ...inner,
            pressed: ctx.pressed ?? inner.pressed,
          })),
    );
  const resolveTone = (name: string): ToneContext[] =>
    resolveRest(name).map((ctx) => ({ ...ctx, pressed: resolvePressed(ctx) }));
  /** A pressed step named through a variable (`--press-tone-ink: var(--team-accent)`): its value in the same rule. */
  const resolvePressed = (ctx: ToneContext): string | undefined => {
    const pressed = ctx.pressed;
    if (pressed === undefined || pressed.startsWith('--color-')) return pressed;
    const same = resolveRest(pressed).filter((c) => c.selector === ctx.selector);
    const only = same[0];
    if (same.length !== 1 || only === undefined)
      throw new Error(
        `${ctx.where}: --press-tone-ink ${pressed} has no single value in \`${ctx.selector}\``,
      );
    return only.rest;
  };

  const inside = jsxContent(srcRoot, keys);
  const entryOf = (key: string, cls: string): boolean => {
    if (cls === key || cls.startsWith(`${key}--`)) return false;
    const byClass = inside.get(key);
    if (byClass === undefined) throw new Error(`press table: ${key} has no JSX entry`);
    if (byClass.has(cls)) return true;
    return [...byClass.keys()].some((t) => t.endsWith('-') && cls.startsWith(t));
  };
  const otherKey = (key: string, compound: readonly string[]): boolean =>
    compound.some((cls) => cls !== key && keys.includes(cls));

  interface Row {
    readonly key: string;
    readonly where: string;
    readonly selector: string;
    readonly decl: Declaration;
    readonly rule: Rule;
  }
  const rows: Row[] = [];
  for (const sheet of sheets) {
    for (const rule of styleRules(sheet)) {
      for (const selector of rule.selectors) {
        const compounds = compoundsOf(selector);
        const subject = compounds.pop() ?? [];
        if (subject.includes('::')) continue;
        for (const key of keys) {
          if (subject.includes(key)) continue;
          if (compounds.some((c) => otherKey(key, c)) && !compounds.some((c) => c.includes(key)))
            continue;
          const found =
            subject.some((cls) => entryOf(key, cls)) ||
            compounds.some((c) => c.includes(key) || c.some((cls) => entryOf(key, cls)));
          if (!found) continue;
          rule.each((node) => {
            if (
              node.type === 'decl' &&
              /^(color|fill|stroke|background|background-color)$/.test(node.prop)
            )
              rows.push({ key, where: at(sheet, node), selector, decl: node, rule });
          });
        }
      }
    }
  }

  const subjectClass = (selector: string): string =>
    /\.([\w-]+)[^.\s>+~]*$/.exec(selector.trim())?.[1] ?? '';
  out.push(
    '',
    '## 按键里的内容（扫当前 CSS 与 JSX，逐行归类）',
    '',
    '| 按键 | 出处 | 颜色 | 门槛与归类 | 静止→按下（按下底） |',
    '|---|---|---|---|---|',
  );
  const tally = new Map<string, number>();
  const count = (kind: string): void => {
    tally.set(kind, (tally.get(kind) ?? 0) + 1);
  };
  let restFails = 0;
  for (const row of rows) {
    if (!/^(color|fill|stroke)$/.test(row.decl.prop)) continue;
    const cite = `${row.where} \`${row.selector.replace(/\s+/g, ' ')}\``;
    const value = row.decl.value.replace(/\s+/g, ' ');
    const line = (kind: string, cells: string): void => {
      count(kind);
      out.push(`| ${row.key} | ${cite} | ${value} | ${kind} | ${cells} |`);
    };
    if (/:disabled|\[aria-busy/.test(row.selector)) {
      line('禁用/忙碌态（不响应按下）', '—');
      continue;
    }
    if (/:active/.test(row.selector)) {
      failures.push(`${row.where}: only press.css selects :active`);
      line('⚠ 按下规则', '—');
      continue;
    }
    const grounds = [...(keySchemes.get(row.key) ?? [])];
    if (grounds.length === 0) {
      line('按下不换色的键（透明度形态或只下沉）', '—');
      continue;
    }
    if (/^(inherit|currentcolor)$/i.test(value)) {
      line('跟键字色（方案表已核）', '—');
      continue;
    }
    const cls = subjectClass(row.selector);
    const need = LARGE.test(row.selector)
      ? LARGE_OR_GRAPHIC
      : NON_TEXT.test(cls) && !TEXT_DESPITE_NAME.has(cls)
        ? LARGE_OR_GRAPHIC
        : BODY_TEXT;

    /**
     * The child's own ground: a rule on the same class that paints one, the one scoped to the key
     * first (`.decrypto-judge-row .decrypto-number-badge`), then the same selector, then any.
     */
    const ownRows = rows.filter(
      (g) =>
        g.key === row.key &&
        /^background(-color)?$/.test(g.decl.prop) &&
        subjectClass(g.selector) === cls &&
        !/^(none|transparent)$/.test(g.decl.value),
    );
    const own =
      ownRows.find((g) =>
        compoundsOf(g.selector)
          .slice(0, -1)
          .some((c) => c.includes(row.key)),
      ) ??
      ownRows.find((g) => g.selector === row.selector) ??
      ownRows[0];
    const ownGround = own === undefined ? undefined : varName(own.decl.value);
    if (own !== undefined && ownGround === undefined)
      throw new Error(`${own.where}: unclassified ground ${own.decl.value}`);
    const ownTokens =
      ownGround === undefined
        ? [undefined]
        : ownGround.startsWith('--color-')
          ? [ownGround]
          : resolveRest(ownGround).map((c) => c.rest);
    // An opaque ground of its own: the key's press never reaches the child's contrast.
    if (ownTokens.every((t) => t !== undefined && parseColor(token(t)).alpha === 1)) {
      line('自有不透明底（按下不变）', `底 ${ownTokens.join(' / ')}`);
      continue;
    }

    /** (rest token, pressed token) pairs this colour can be, with a label per context. */
    const pairs: { label: string; rest: string; pressed: (s: SchemeName) => string }[] = [];
    let kind: string;
    const read = pressRead(value);
    if (read !== undefined && read.family === 'tone') {
      kind = '第七族（间接色）';
      for (const ctx of resolveTone(read.rest)) {
        const pressed = ctx.pressed ?? ctx.rest;
        pairs.push({ label: `${ctx.where} `, rest: ctx.rest, pressed: () => pressed });
      }
    } else if (read !== undefined && read.family === 'text') {
      kind = '深色档按下换正文';
      pairs.push({ label: '', rest: read.rest, pressed: () => '--color-text' });
    } else if (read !== undefined) {
      const familyToken = FAMILY_TOKEN[read.family];
      if (familyToken === undefined || familyToken !== read.rest) {
        failures.push(`${row.where}: --_press-${read.family}-ink falls back to ${read.rest}`);
        line('⚠ 族与静止色不符', '—');
        continue;
      }
      kind = '六族接入';
      const greyFamily =
        read.family === 'muted' || read.family === 'secondary' ? read.family : undefined;
      if (greyFamily !== undefined) {
        const named = keyGreys.get(row.key)?.[greyFamily] ?? new Set<SchemeName>();
        if (named.size === 0) {
          failures.push(
            `${row.where}: ${row.key} holds ${greyFamily} text but names no --press-grey-${greyFamily}`,
          );
          line('⚠ 键没点灰字档', '—');
          continue;
        }
        for (const s of named) {
          if (!grounds.includes(s))
            failures.push(`${row.where}: ${row.key} names the ${s} grey but presses another fill`);
        }
        pairs.push({
          label: '',
          rest: read.rest,
          // A key pressing a light-type scheme has no greys: its grey text keeps its colour.
          pressed: (s) => pressLook(PRESS_SCHEMES[s]).greys?.[greyFamily] ?? read.rest,
        });
      } else {
        const pressedToken = FAMILY_PRESSED[read.family];
        if (pressedToken === undefined)
          throw new Error(`press table: no pressed step for ${read.family}`);
        pairs.push({ label: '', rest: read.rest, pressed: () => pressedToken });
      }
    } else {
      const name = varName(value);
      if (name === undefined) {
        failures.push(`${row.where}: unclassified colour ${value}`);
        line('⚠ 未归类', '—');
        continue;
      }
      if (name.startsWith('--color-')) {
        const family = FAMILY_OF_TOKEN.get(name);
        if (family !== undefined) {
          failures.push(
            `${row.where}: ${name} inside a key reads var(--_press-${family}-ink, var(${name}))`,
          );
          line('⚠ 六族未接入', '—');
          continue;
        }
        kind = '全墨/自有色';
        pairs.push({ label: '', rest: name, pressed: () => name });
      } else {
        kind = '间接色（按下不换）';
        for (const ctx of resolveTone(name)) {
          const family = FAMILY_OF_TOKEN.get(ctx.rest);
          if (family !== undefined) {
            failures.push(
              `${row.where}: ${name} holds ${ctx.rest} (${ctx.where}); read it as var(--_press-tone-ink, var(${name}))`,
            );
          }
          pairs.push({ label: `${ctx.where} `, rest: ctx.rest, pressed: () => ctx.rest });
        }
      }
    }

    const cells: string[] = [];
    for (const pair of pairs) {
      for (const s of grounds) {
        const look = pressLook(PRESS_SCHEMES[s]);
        for (const backdrop of backdropsOf(s)) {
          for (const ownToken of ownTokens) {
            const keyRest = flatten(look.before, backdrop);
            const keyPressed = flatten(look.pressed, backdrop);
            const groundRest = ownToken === undefined ? keyRest : flatten(token(ownToken), keyRest);
            const groundPressed =
              ownToken === undefined ? keyPressed : flatten(token(ownToken), keyPressed);
            const pressedValue = pair.pressed(s);
            const restColour = token(pair.rest);
            const pressedColour = pressedValue.startsWith('#') ? pressedValue : token(pressedValue);
            const atRest = contrast(restColour, groundRest);
            const pressed = contrast(pressedColour, groundPressed);
            let flag = '';
            if (atRest < need) {
              flag = '（main 静止已不达标）';
              restFails++;
            } else if (pressed < need) {
              flag = ' ⚠ 按下跌破';
              failures.push(
                `${row.where}: ${row.key} ${pair.rest}→${pressedValue} on ${s}@${backdrop}: ${fmt(pressed)} < ${need}`,
              );
            }
            cells.push(
              `${pair.label}${s}${backdropsOf(s).length > 1 ? `@${backdrop}` : ''}${ownToken === undefined ? '' : ` 自有底 ${ownToken.replace('--color-', '')}`}: ${fmt(atRest)}→${fmt(pressed)}${flag}`,
            );
          }
        }
      }
    }
    line(
      `${need === BODY_TEXT ? '正文 4.5' : '图形/大字 3'}，${kind}`,
      [...new Set(cells)].join('<br>'),
    );
  }
  out.push(
    '',
    `归类计数：${[...tally].map(([k, v]) => `${k} ${String(v)}`).join('；')}；main 静止已不达标 ${String(restFails)}`,
  );

  // Cross-check: every grey a key names belongs to a scheme it presses.
  for (const [key, greys] of keyGreys) {
    for (const s of [...greys.muted, ...greys.secondary]) {
      if (!(keySchemes.get(key)?.has(s) ?? false))
        failures.push(`${key}: names the ${s} grey step without pressing ${s}`);
    }
  }

  // ── 4. Inherited ink on its placement ──────────────────────────────────────────────────
  for (const name of Object.keys(PRESS_SCHEMES)) {
    if ('inkFrom' in scheme(name) && !PLACEMENT_KEYS.some((p) => p.scheme === name))
      failures.push(
        `scheme ${name} takes its ink from the placement but no PLACEMENT_KEYS entry uses it`,
      );
  }
  const sites = placementCallSites(srcRoot);
  out.push(
    '',
    '## 继承字色的实际放置面（字色跟放置处的键）',
    '',
    '| 调用处 | 按键 / 方案 | 放置底 | 继承字色 | 静止→按下 | 依据 |',
    '|---|---|---|---|---|---|',
  );
  for (const site of sites) {
    const placement = placements[site.site];
    if (placement === undefined) {
      failures.push(`${site.site}: ${site.key} inherits its ink; register its ground and ink`);
      out.push(`| ${site.line} | ${site.key} / ${site.scheme} | ⚠ 未登记 | — | — | — |`);
      continue;
    }
    const spec = scheme(site.scheme);
    const need = 'content' in spec && spec.content === 'icon' ? LARGE_OR_GRAPHIC : BODY_TEXT;
    const look = pressLook(spec);
    for (const at of placement) {
      const ground = token(at.ground);
      const ink = token(at.ink);
      const before = contrast(ink, ground);
      const ratio = contrast(ink, flatten(look.pressed, flatten(look.before, ground)));
      // A resting pair already under the bar is main's, not the press's: listed, not failed.
      const regressed = before >= need && ratio < need;
      if (regressed)
        failures.push(
          `${site.site}: ${at.ink} on pressed ${at.ground} ${fmt(ratio)} < ${String(need)}`,
        );
      out.push(
        `| ${site.line} | ${site.key} / ${site.scheme} | ${at.ground} ${upper(ground)} | ${at.ink} | ${fmt(before)}→${fmt(ratio)}${regressed ? ' ⚠' : before < need ? '（main 静止已不达标）' : ''} | ${at.why} |`,
      );
    }
  }
  for (const registered of Object.keys(placements)) {
    if (!sites.some((s) => s.site === registered))
      failures.push(`${registered}: registered placement has no call site`);
  }

  out.push('', `failures: ${String(failures.length)}`, ...failures.map((f) => `- ${f}`));
  return { markdown: out.join('\n'), failures, placementSites: sites };
}
