/**
 * A game picker shelf takes a column fewer where its boxes would need a picker name at its longest
 * below the plates' floor (GameCabinet.css, the `game-cabinet-shelf` container queries). A container
 * query takes no custom property, so its width is written out as a sum of the floor (a rem, which
 * follows the reader's text size) and the boxes' px edges; this contract derives each width from
 * the tokens it rests on, at the default text size and an enlarged one so the rem and the px terms
 * are each held, and holds the premise it was derived on: no picker name is longer than
 * GAME_PICKER_NAME_MAX_CHARS. A longer name is a decision to take when it is named, not a plate
 * that quietly spills.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import postcss, { Rule } from 'postcss';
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

  it('move their row starts (bays and boards) at the widths their layouts change', () => {
    const layoutWidths = new Set(steps.map((step) => step.params));
    const strays: string[] = [];
    cabinet.walkAtRules('container', (rule) => {
      if (!layoutWidths.has(rule.params)) strays.push(rule.params);
    });
    expect(strays).toEqual([]);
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
