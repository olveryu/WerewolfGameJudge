/** Werewolf-owned public statistics query. */

import type {
  WerewolfCampStats,
  WerewolfPublicStats,
} from '@game-judge/game-engine/games/werewolf/public';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { createDb } from '../../db';
import type { Env } from '../../env';
import { gameSettlementResults, werewolfLegacyCampCounts } from './dbSchema';

/** A settled game counts toward public camp statistics two hours after settlement. */
const VISIBILITY_DELAY_MS = 2 * 60 * 60 * 1000;
const rowSchema = z.strictObject({
  camp: z.enum(['wolf', 'god', 'villager', 'third']).nullable(),
  count: z.number().int().nonnegative().nullable(),
  nextSettledAt: z.iso.datetime().nullable(),
});

/**
 * Count visible settlements plus frozen legacy counts in one snapshot.
 *
 * `settled_at` is always `toISOString()` output, so string comparison against the ISO cutoff is
 * chronological and both range scans use idx_game_settlement_results_user_settled.
 */
export async function getWerewolfPublicUserStats(
  userId: string,
  bindings: Env,
  nowMs = Date.now(),
): Promise<WerewolfPublicStats> {
  const cutoff = new Date(nowMs - VISIBILITY_DELAY_MS).toISOString();
  const results = gameSettlementResults;
  const legacy = werewolfLegacyCampCounts;
  const rawRows = await createDb(bindings.DB).all(sql`
    WITH visible AS (
      SELECT ${results.camp} AS camp, count(*) AS count
        FROM ${results}
        WHERE ${results.userId} = ${userId} AND ${results.settledAt} <= ${cutoff}
        GROUP BY ${results.camp}
      UNION ALL SELECT 'wolf', ${legacy.wolfCount} FROM ${legacy} WHERE ${legacy.userId} = ${userId}
      UNION ALL SELECT 'god', ${legacy.godCount} FROM ${legacy} WHERE ${legacy.userId} = ${userId}
      UNION ALL SELECT 'villager', ${legacy.villagerCount}
        FROM ${legacy} WHERE ${legacy.userId} = ${userId}
      UNION ALL SELECT 'third', ${legacy.thirdCount}
        FROM ${legacy} WHERE ${legacy.userId} = ${userId}
    )
    SELECT camp, SUM(count) AS count, NULL AS nextSettledAt FROM visible GROUP BY camp
    UNION ALL
    SELECT NULL, NULL, (
      SELECT MIN(${results.settledAt}) FROM ${results}
      WHERE ${results.userId} = ${userId} AND ${results.settledAt} > ${cutoff}
    )
  `);
  const rows = z.array(rowSchema).parse(rawRows);

  const counts: Record<keyof WerewolfCampStats['counts'], number> = {
    wolf: 0,
    god: 0,
    villager: 0,
    third: 0,
  };
  let nextVisibilityAt: number | null = null;
  for (const row of rows) {
    if (row.camp === null) {
      nextVisibilityAt =
        row.nextSettledAt === null ? null : Date.parse(row.nextSettledAt) + VISIBILITY_DELAY_MS;
    } else {
      if (row.count === null) throw new Error('Werewolf camp count missing');
      counts[row.camp] = row.count;
    }
  }

  const total = counts.wolf + counts.god + counts.villager + counts.third;
  return { gameType: 'werewolf', campStats: { total, counts }, nextVisibilityAt };
}
