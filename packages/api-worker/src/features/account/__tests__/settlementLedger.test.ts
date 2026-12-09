/**
 * settlementLedger: the level-up golden-pack rule exists as a SQL expression (the write computes
 * the levels in SQL) and as a function (the read-back verifies a replayed row). Both run here over
 * the same level pairs, so they cannot drift apart.
 */
import { LEVEL_UP_GOLDEN_PACKS } from '@game-judge/game-engine/product/rewards';
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';

import { LEVEL_UP_GOLDEN_PACKS_SQL, levelUpGoldenPacks } from '../settlementLedger';

const LEVEL_PAIRS: readonly (readonly [previousLevel: number, newLevel: number])[] = [
  [1, 1],
  [1, 2],
  [3, 5],
  [10, 14],
  [50, 51],
  [7, 6],
];

it.each(LEVEL_PAIRS)(
  'the SQL expression and the read-back function agree from level %i to %i',
  async (previousLevel, newLevel) => {
    const row = await env.DB.prepare(
      `SELECT ${LEVEL_UP_GOLDEN_PACKS_SQL} AS packs
       FROM (SELECT ?1 AS previous_level, ?2 AS new_level)`,
    )
      .bind(previousLevel, newLevel)
      .first<{ packs: number }>();
    expect(row?.packs).toBe(levelUpGoldenPacks(previousLevel, newLevel));
  },
);

it('earns one golden pack per level gained and none without a level-up', () => {
  expect(levelUpGoldenPacks(3, 5)).toBe(2 * LEVEL_UP_GOLDEN_PACKS);
  expect(levelUpGoldenPacks(4, 4)).toBe(0);
});
