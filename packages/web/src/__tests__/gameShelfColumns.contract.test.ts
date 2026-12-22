/**
 * A game picker shelf takes a column fewer where its boxes would stand narrower than their least
 * width (GameCabinet.css, the `game-cabinet-shelf` container queries). A container query takes no
 * custom property, so its width is written out as a sum of px; this contract derives each width
 * from the tokens it rests on, and holds the pictures' `sizes` (gamePicker.ts GAME_BOX_SIZES) to
 * the same steps. It also holds what the column changes must keep: every row's first slot draws
 * the row's bay and board at every width, and the main shelf's first box (the hero) stays the
 * largest box on the picker however its half boxes or the mini games' boxes stand, two or three to
 * a row or alone.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import postcss, { AtRule, Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

import {
  GAME_BOX_SIZES,
  type GameBoxSize,
  gamePickerShelves,
} from '@/features/navigation/model/gamePicker';

const SRC_DIR = join(import.meta.dirname, '..');
/** The root font size the widths are evaluated at: they are px, so any would do. */
const ROOT_PX = 16;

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

/** The narrowest shelf `columns` boxes of `size` stand on at their least width, a gap apart. */
function shelfWidthFor(size: 'small' | 'half', columns: number): number {
  return (
    columns * tokenPx(`--size-game-box-min-${size}`, ROOT_PX) +
    (columns - 1) * tokenPx('--space-cabinet-shelf-gap', ROOT_PX)
  );
}

/** The share of its shelf a box alone on a shelf of two or three columns stands at. */
function aloneShare(): number {
  const [, percent] = /^(\d+(?:\.\d+)?)%$/.exec(tokenValue('--space-cabinet-slot-alone')) ?? [];
  if (percent === undefined) {
    throw new Error(`[FAIL-FAST] --space-cabinet-slot-alone is not a percentage`);
  }
  return 1 - (2 * Number(percent)) / 100;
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

  it('take a column fewer exactly where the columns would stand narrower than their least width', () => {
    for (const step of steps) {
      const size = SHELF_BOX_SIZE.get(step.shelfColumns);
      if (size === undefined) throw new Error(`[FAIL-FAST] No box size for ${step.params}`);
      expect(evaluateCalc(step.widthCalc, ROOT_PX), step.params).toBeCloseTo(
        shelfWidthFor(size, step.columns + 1),
        6,
      );
    }
  });

  it('size the pictures at the steps the shelves take (the `sizes` media conditions)', () => {
    // The shelf is the viewport less what GAME_BOX_SIZES subtracts from it.
    const [, chrome] = /^calc\(min\(100vw, 600px\) - (\d+)px\)$/.exec(GAME_BOX_SIZES.hero) ?? [];
    if (chrome === undefined) throw new Error(`[FAIL-FAST] hero sizes: ${GAME_BOX_SIZES.hero}`);
    const conditions = (size: GameBoxSize): number[] =>
      [...GAME_BOX_SIZES[size].matchAll(/\(width < (\d+)px\)/g)].map(([, width]) => Number(width));
    for (const [shelfColumns, size] of SHELF_BOX_SIZE) {
      const expected = steps
        .filter((step) => step.shelfColumns === shelfColumns)
        .sort((a, b) => a.columns - b.columns)
        .map((step) => Math.ceil(evaluateCalc(step.widthCalc, ROOT_PX)) + Number(chrome));
      expect(conditions(size), size).toEqual(expected);
      expect(GAME_BOX_SIZES[size], size).toContain(`* ${aloneShare().toFixed(2)})`);
    }
  });

  it('start a row (its bay and its board) at every slot that opens a row, at every width', () => {
    const rules = rowStartRules();
    const queryWidths = [...new Set(steps.map((step) => step.params))].map((params) => {
      const step = steps.find((candidate) => candidate.params === params);
      if (step === undefined) throw new Error(`[FAIL-FAST] No step for ${params}`);
      return { params, width: evaluateCalc(step.widthCalc, ROOT_PX) };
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

  it('stand a box alone on a shelf of two or three columns at its share of the shelf, centred', () => {
    for (const shelfColumns of SHELF_BOX_SIZE.keys()) {
      const lone = steps.find((step) => step.shelfColumns === shelfColumns && step.columns === 1);
      if (lone === undefined)
        throw new Error(`[FAIL-FAST] Shelf ${shelfColumns} never stands one to a row`);
      const paddings: string[] = [];
      cabinet.walkAtRules('container', (rule) => {
        if (rule.params !== lone.params) return;
        rule.walkDecls('padding-inline', (decl) => {
          if (
            decl.parent instanceof Rule &&
            decl.parent.selector ===
              `.game-cabinet-row[data-columns='${shelfColumns}'] > .game-cabinet-slot`
          ) {
            paddings.push(decl.value);
          }
        });
      });
      expect(paddings, lone.params).toEqual(['var(--space-cabinet-slot-alone)']);
    }
  });

  it('keep the hero the largest box on the picker at every shelf width', () => {
    const gap = tokenPx('--space-cabinet-shelf-gap', ROOT_PX);
    const widthStep = (shelfColumns: number, shelf: number): number =>
      Math.min(
        shelfColumns,
        ...steps
          .filter(
            (step) =>
              step.shelfColumns === shelfColumns && shelf < evaluateCalc(step.widthCalc, ROOT_PX),
          )
          .map((step) => step.columns),
      );
    const boxWidth = (shelfColumns: number, shelf: number): number => {
      const columns = widthStep(shelfColumns, shelf);
      return columns === 1 ? shelf * aloneShare() : (shelf - (columns - 1) * gap) / columns;
    };
    for (const purpose of ['create', 'guide'] as const) {
      const [hero, halves] = gamePickerShelves(purpose, 'main');
      const [smalls] = gamePickerShelves(purpose, 'mini');
      if (hero === undefined || halves === undefined || smalls === undefined) {
        throw new Error('[FAIL-FAST] The picker lays out a hero, a half and a small shelf');
      }
      const [heroOption] = hero.options;
      if (heroOption === undefined) throw new Error('[FAIL-FAST] The hero shelf is empty');
      const others = [
        ...halves.options.map((option) => ({ option, shelfColumns: halves.columns })),
        ...smalls.options.map((option) => ({ option, shelfColumns: smalls.columns })),
      ];
      // Every shelf from narrower than any phone at any page zoom leaves the picker to the widest.
      for (let shelf = 120; shelf <= 500; shelf += 1) {
        const heroHeight = (shelf * heroOption.boxArt.height) / heroOption.boxArt.width;
        for (const { option, shelfColumns } of others) {
          const width = boxWidth(shelfColumns, shelf);
          const height = (width * option.boxArt.height) / option.boxArt.width;
          const at = `${option.gameType} on a ${shelf}px shelf (${purpose})`;
          expect(width, at).toBeLessThan(shelf);
          expect(width * height, at).toBeLessThan(shelf * heroHeight);
        }
      }
    }
  });
});
