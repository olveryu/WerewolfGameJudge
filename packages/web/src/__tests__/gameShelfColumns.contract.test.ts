/**
 * The mini games' shelf goes from three columns to two where three would set a title plate below
 * its floor (GameCabinet.css, the `game-cabinet-shelf` container query). A container query takes no
 * custom property, so its width is written out; this contract derives it from the tokens it rests
 * on, and holds the premise it was derived on: no mini game's name is longer than five characters.
 * A longer name is a decision to take when it is named (a lower threshold, or a shorter name), not
 * a plate that quietly shrinks below its floor.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

import { gamePickerOptions } from '@/features/navigation/model/gamePicker';

const SRC_DIR = join(import.meta.dirname, '..');
const ROOT_FONT_PX = 16;
/** The longest mini game name the threshold is derived for. */
const SMALL_NAME_MAX_CHARS = 5;
const THREE_COLUMNS = 3;

function tokenPx(name: string): number {
  let value: string | undefined;
  postcss.parse(readFileSync(join(SRC_DIR, 'theme/tokens.css'), 'utf8')).walkDecls(name, (decl) => {
    value = decl.value;
  });
  if (value === undefined) throw new Error(`[FAIL-FAST] tokens.css declares no ${name}`);
  const [, amount, unit] = /^(\d+(?:\.\d+)?)(px|rem)$/.exec(value) ?? [];
  if (amount === undefined || unit === undefined) {
    throw new Error(`[FAIL-FAST] ${name} is not a px or rem length: ${value}`);
  }
  return unit === 'rem' ? Number(amount) * ROOT_FONT_PX : Number(amount);
}

function shelfQueryWidthsRem(): string[] {
  const widths: string[] = [];
  postcss
    .parse(readFileSync(join(SRC_DIR, 'routes/games/GameCabinet.css'), 'utf8'))
    .walkAtRules('container', (rule) => {
      const width = /^game-cabinet-shelf \(width < (\d+(?:\.\d+)?)rem\)$/.exec(rule.params)?.[1];
      if (width === undefined) {
        throw new Error(`[FAIL-FAST] An unexpected container query: ${rule.params}`);
      }
      widths.push(width);
    });
  return widths;
}

describe('the mini games shelf columns', () => {
  it('goes to two columns exactly where three would set a five-character name below the floor', () => {
    const floor = tokenPx('--font-game-box-plate-min');
    const front =
      SMALL_NAME_MAX_CHARS * floor +
      (SMALL_NAME_MAX_CHARS - 1) * tokenPx('--letter-game-box-plate-small') +
      2 * tokenPx('--space-game-box-plate-inline-small') +
      2 * tokenPx('--space-game-box-plate-edge');
    const column = front + tokenPx('--size-game-box-depth-small');
    const threshold =
      THREE_COLUMNS * column + (THREE_COLUMNS - 1) * tokenPx('--space-cabinet-shelf-gap');

    const widths = shelfQueryWidthsRem();
    expect(widths.length).toBeGreaterThan(0);
    for (const width of widths) expect(Number(width) * ROOT_FONT_PX).toBe(threshold);
  });

  it('names no mini game with more than five characters', () => {
    const names = [...gamePickerOptions('create', 'mini'), ...gamePickerOptions('guide', 'mini')]
      .map((option) => option.displayName)
      .filter((name) => Array.from(name).length > SMALL_NAME_MAX_CHARS);

    expect(names).toEqual([]);
  });
});
