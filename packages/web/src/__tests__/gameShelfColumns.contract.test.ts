/**
 * A game picker shelf takes a column fewer where its boxes would need a picker name at its longest
 * below the plates' floor (GameCabinet.css, the `game-cabinet-shelf` container queries). A container
 * query takes no custom property, so its width is written out as a sum of the floor (a rem, which
 * follows the reader's text size) and the boxes' px edges; this contract derives each width from
 * the tokens it rests on, at the default text size and an enlarged one so the rem and the px terms
 * are each held, and holds the premise it was derived on: no picker name is longer than
 * GAME_PICKER_NAME_MAX_CHARS. A longer name is a decision to take when it is named, not a plate
 * that quietly spills. It also holds what the column changes must keep: every row's first slot
 * draws the row's bay and board at every width, and the main shelf's hero keeps the largest front
 * when its half boxes stand alone.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import postcss, { AtRule, Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

import { gamePickerOptions } from '@/features/navigation/model/gamePicker';
import {
  GAME_PICKER_NAME_MAX_CHARS,
  gamePickerNameFits,
} from '@/features/navigation/model/gamePickerName';

const SRC_DIR = join(import.meta.dirname, '..');
/** The default text size, and an enlarged one (125%): the widths must hold at both. */
const ROOT_FONT_SIZES_PX = [16, 20] as const;

/** The boxes each multi-column shelf holds (GameTierPage.tsx), by their tokens' suffix. */
const SHELF_BOX_SIZE = new Map<number, 'small' | 'half'>([
  [3, 'small'],
  [2, 'half'],
]);

const tokens = postcss.parse(readFileSync(join(SRC_DIR, 'theme/tokens.css'), 'utf8'));
const cabinet = postcss.parse(readFileSync(join(SRC_DIR, 'routes/games/GameCabinet.css'), 'utf8'));

function tokenValue(name: string): string {
  let value: string | undefined;
  tokens.walkDecls(name, (decl) => {
    value = decl.value;
  });
  if (value === undefined) throw new Error(`[FAIL-FAST] tokens.css declares no ${name}`);
  return value;
}

function tokenPx(name: string, rootPx: number): number {
  const value = tokenValue(name);
  const [, amount, unit] = /^(\d+(?:\.\d+)?)(px|rem)$/.exec(value) ?? [];
  if (amount === undefined || unit === undefined) {
    throw new Error(`[FAIL-FAST] ${name} is not a px or rem length: ${value}`);
  }
  return unit === 'rem' ? Number(amount) * rootPx : Number(amount);
}

/**
 * Evaluates a calc() sum of px and rem lengths at a root font size: numbers, `px`, `rem`, + − × ÷
 * and parentheses, the only terms the shelves' widths are written in.
 */
function evaluateCalc(expression: string, rootPx: number): number {
  const terms = expression.match(/\d+(?:\.\d+)?(?:px|rem)?|\S/g) ?? [];
  let index = 0;
  const take = (): string => {
    const term = terms[index];
    if (term === undefined) throw new Error(`[FAIL-FAST] calc() ends early: ${expression}`);
    index += 1;
    return term;
  };
  const primary = (): number => {
    const term = take();
    if (term === '(') {
      const value = sum();
      if (take() !== ')') throw new Error(`[FAIL-FAST] calc() misses a ')': ${expression}`);
      return value;
    }
    const [, amount, unit] = /^(\d+(?:\.\d+)?)(px|rem)?$/.exec(term) ?? [];
    if (amount === undefined) throw new Error(`[FAIL-FAST] calc() term "${term}": ${expression}`);
    return unit === 'rem' ? Number(amount) * rootPx : Number(amount);
  };
  const product = (): number => {
    let value = primary();
    for (let op = terms[index]; op === '*' || op === '/'; op = terms[index]) {
      take();
      value = op === '*' ? value * primary() : value / primary();
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    for (let op = terms[index]; op === '+' || op === '-'; op = terms[index]) {
      take();
      value = op === '+' ? value + product() : value - product();
    }
    return value;
  };
  const value = sum();
  if (index !== terms.length) throw new Error(`[FAIL-FAST] calc() trails: ${expression}`);
  return value;
}

/** One shelf layout query: its width, and the shelf and the column count it lays that shelf at. */
interface ShelfStep {
  readonly params: string;
  readonly widthCalc: string;
  readonly shelfColumns: number;
  readonly columns: number;
}

const SHELF_QUERY = /^game-cabinet-shelf \(width < calc\((.+)\)\)$/;

function shelfSteps(): ShelfStep[] {
  const steps: ShelfStep[] = [];
  cabinet.walkAtRules('container', (rule) => {
    const widthCalc = SHELF_QUERY.exec(rule.params)?.[1];
    if (widthCalc === undefined) {
      throw new Error(`[FAIL-FAST] An unexpected container query: ${rule.params}`);
    }
    rule.walkDecls('grid-template-columns', (decl) => {
      const selector = decl.parent instanceof Rule ? decl.parent.selector : '';
      const shelf = /^\.game-cabinet-row\[data-columns='(\d)'\]$/.exec(selector)?.[1];
      const columns =
        decl.value === 'minmax(0, 1fr)'
          ? '1'
          : /^repeat\((\d), minmax\(0, 1fr\)\)$/.exec(decl.value)?.[1];
      if (shelf === undefined || columns === undefined) {
        throw new Error(`[FAIL-FAST] ${rule.params} lays out "${selector}" as ${decl.value}`);
      }
      steps.push({
        params: rule.params,
        widthCalc,
        shelfColumns: Number(shelf),
        columns: Number(columns),
      });
    });
  });
  return steps;
}

/** The narrowest shelf `columns` boxes of `size` fit on, each front holding the longest name. */
function shelfWidthFor(size: 'small' | 'half', columns: number, rootPx: number): number {
  const type = size === 'small' ? '--font-game-box-plate-small' : '--font-title';
  const floor = Math.max(
    tokenPx('--font-game-box-plate-min', rootPx),
    tokenPx(type, rootPx) / Number(tokenValue('--ratio-game-box-plate-range')),
  );
  const front =
    GAME_PICKER_NAME_MAX_CHARS * floor +
    2 * tokenPx(`--space-game-box-plate-inline-${size}`, rootPx) +
    2 * tokenPx('--space-game-box-plate-edge', rootPx);
  const column = front + tokenPx(`--size-game-box-depth-${size}`, rootPx);
  return columns * column + (columns - 1) * tokenPx('--space-cabinet-shelf-gap', rootPx);
}

/**
 * A rule that draws or clears a row's start on a shelf's slots (GameCabinet.css):
 * `.game-cabinet-row[data-columns='N'] > .game-cabinet-slot`, picked to every `A`th slot from the
 * first by `:where(:nth-child(An + 1))` or to every slot, then `::before` (the bay) or `::after`
 * (the board), its `content` `''` (drawn) or `none`. The picks are `:where()`, so every such rule
 * weighs the same and the later one in source order decides.
 */
interface RowStartRule {
  readonly shelfColumns: number;
  readonly every: number;
  readonly pseudo: '::before' | '::after';
  readonly drawn: boolean;
  /** The container query the rule sits in; undefined for a rule outside any. */
  readonly query: string | undefined;
}

const ROW_START_SELECTOR =
  /^\.game-cabinet-row\[data-columns='(\d)'\] > \.game-cabinet-slot(?::where\(:nth-child\((\d)n \+ 1\)\))?(::before|::after)$/;

function rowStartRules(): RowStartRule[] {
  const rules: RowStartRule[] = [];
  cabinet.walkDecls('content', (decl) => {
    const rule = decl.parent;
    if (!(rule instanceof Rule))
      throw new Error(`[FAIL-FAST] content outside a rule: ${decl.toString()}`);
    const query = rule.parent instanceof AtRule ? rule.parent.params : undefined;
    for (const selector of rule.selectors) {
      const match = ROW_START_SELECTOR.exec(selector);
      if (match === null) {
        throw new Error(`[FAIL-FAST] An unexpected content rule: ${selector}`);
      }
      const [, shelf, every, pseudo] = match;
      if (decl.value !== "''" && decl.value !== 'none') {
        throw new Error(`[FAIL-FAST] ${selector} sets content to ${decl.value}`);
      }
      rules.push({
        shelfColumns: Number(shelf),
        every: every === undefined ? 1 : Number(every),
        pseudo: pseudo === '::before' ? '::before' : '::after',
        drawn: decl.value === "''",
        query,
      });
    }
  });
  return rules;
}

describe('the game picker shelves', () => {
  const steps = shelfSteps();

  it('step every multi-column shelf down one column at a time, to one', () => {
    for (const shelf of SHELF_BOX_SIZE.keys()) {
      const counts = steps
        .filter((step) => step.shelfColumns === shelf)
        .map((step) => step.columns)
        .sort((a, b) => b - a);
      expect(counts).toEqual(Array.from({ length: shelf - 1 }, (_, i) => shelf - 1 - i));
    }
    expect(steps.filter((step) => !SHELF_BOX_SIZE.has(step.shelfColumns))).toEqual([]);
  });

  it('take a column fewer exactly where the columns would set the longest name below its floor', () => {
    for (const step of steps) {
      const size = SHELF_BOX_SIZE.get(step.shelfColumns);
      if (size === undefined) throw new Error(`[FAIL-FAST] No box size for ${step.params}`);
      for (const rootPx of ROOT_FONT_SIZES_PX) {
        expect(evaluateCalc(step.widthCalc, rootPx), `${step.params} at ${rootPx}px`).toBeCloseTo(
          shelfWidthFor(size, step.columns + 1, rootPx),
          6,
        );
      }
    }
  });

  it('start a row (its bay and its board) at every slot that opens a row, at every width', () => {
    const rules = rowStartRules();
    const queryWidths = [...new Set(steps.map((step) => step.params))].map((params) => {
      const step = steps.find((candidate) => candidate.params === params);
      if (step === undefined) throw new Error(`[FAIL-FAST] No step for ${params}`);
      return { params, width: evaluateCalc(step.widthCalc, ROOT_FONT_SIZES_PX[0]) };
    });
    // Just under every query's width, and a shelf wider than all of them.
    const widths = [...queryWidths.map((query) => query.width - 0.5), 10_000];
    for (const width of widths) {
      const active = new Set(
        queryWidths.filter((query) => width < query.width).map((query) => query.params),
      );
      for (const shelf of [1, ...SHELF_BOX_SIZE.keys()]) {
        const columns = Math.min(
          shelf,
          ...steps
            .filter((step) => step.shelfColumns === shelf && active.has(step.params))
            .map((step) => step.columns),
        );
        // Two of the widest rows, so every row-start pattern repeats.
        const slots = Array.from({ length: 2 * shelf }, (_, index) => index + 1);
        for (const pseudo of ['::before', '::after'] as const) {
          const drawn = slots.filter((slot) => {
            let content = false;
            for (const rule of rules) {
              const applies =
                rule.shelfColumns === shelf &&
                rule.pseudo === pseudo &&
                (rule.query === undefined || active.has(rule.query)) &&
                (slot - 1) % rule.every === 0;
              if (applies) content = rule.drawn;
            }
            return content;
          });
          const opening = slots.filter((slot) => (slot - 1) % columns === 0);
          expect(drawn, `shelf ${shelf} at ${width}px (${columns} columns), ${pseudo}`).toEqual(
            opening,
          );
        }
      }
    }
  });

  it('keep the hero the largest front on the main shelf, its half boxes two to a row or alone', () => {
    const ratio = (name: string): number => {
      const [, width, height] = /^(\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?)$/.exec(tokenValue(name)) ?? [];
      if (width === undefined || height === undefined) {
        throw new Error(`[FAIL-FAST] ${name} is not a w / h ratio: ${tokenValue(name)}`);
      }
      return Number(width) / Number(height);
    };
    // Alone on its row, a half box takes the lone ratio: the rule in the half shelf's one-column query.
    const lone = steps.find((step) => step.shelfColumns === 2 && step.columns === 1);
    if (lone === undefined) throw new Error('[FAIL-FAST] The half shelf never stands one to a row');
    const loneRatios: string[] = [];
    cabinet.walkAtRules('container', (rule) => {
      if (rule.params !== lone.params) return;
      rule.walkDecls('--game-box-ratio', (decl) => {
        if (
          decl.parent instanceof Rule &&
          decl.parent.selector === ".game-cabinet-row[data-columns='2'] .game-box"
        ) {
          loneRatios.push(decl.value);
        }
      });
    });
    expect(loneRatios).toEqual(['var(--ratio-game-box-half-alone)']);

    const rootPx = ROOT_FONT_SIZES_PX[0];
    const gap = tokenPx('--space-cabinet-shelf-gap', rootPx);
    const heroDepth = tokenPx('--size-game-box-depth-hero', rootPx);
    const halfDepth = tokenPx('--size-game-box-depth-half', rootPx);
    const heroArea = (shelf: number) => (shelf - heroDepth) ** 2 / ratio('--ratio-game-box-hero');
    const loneWidth = evaluateCalc(lone.widthCalc, rootPx);
    // Every shelf from four hero depths wide (narrower than any phone at any page zoom leaves the
    // picker) to well past the widest phone.
    for (let shelf = 4 * heroDepth; shelf <= 1_000; shelf += 1) {
      const half =
        shelf < loneWidth
          ? (shelf - halfDepth) ** 2 / ratio('--ratio-game-box-half-alone')
          : ((shelf - gap) / 2 - halfDepth) ** 2 / ratio('--ratio-game-box-half');
      expect(half, `a half box front on a ${shelf}px shelf`).toBeLessThanOrEqual(heroArea(shelf));
    }
  });

  it('name no picker game longer than the shelves allow', () => {
    const names = (['create', 'guide'] as const)
      .flatMap((purpose) => [
        ...gamePickerOptions(purpose, 'main'),
        ...gamePickerOptions(purpose, 'mini'),
      ])
      .map((option) => option.displayName)
      .filter((name) => !gamePickerNameFits(name));

    expect(names).toEqual([]);
  });
});
