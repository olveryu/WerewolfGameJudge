/** Werewolf-owned public statistics query. */
import type {
  WerewolfCampStats,
  WerewolfPublicStats,
} from '@game-judge/game-engine/games/werewolf/public';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { createDb } from '../../db';
import type { Env } from '../../env';
import { matchPolicy } from '../../features/account/matchPolicy';
import { gameSettlementResults, werewolfLegacyCampCounts } from './dbSchema';

const { visibilityDelayMs: WEREWOLF_VISIBILITY_DELAY_MS } = matchPolicy('werewolf');
const count = z.int().nonnegative();
const rowSchema = z.strictObject({
  wolf: count,
  god: count,
  villager: count,
  third: count,
  nextSettledAt: z.iso.datetime().nullable(),
});

/** Read each generation once, without a temporary grouped result or a per-match join. */
export async function getWerewolfPublicUserStats(
  userId: string,
  bindings: Env,
  nowMs = Date.now(),
): Promise<WerewolfPublicStats> {
  const cutoffMs = nowMs - WEREWOLF_VISIBILITY_DELAY_MS;
  const cutoff = new Date(cutoffMs).toISOString();
  const results = gameSettlementResults;
  const legacy = werewolfLegacyCampCounts;
  const rawRows = await createDb(bindings.DB).all(sql`
    SELECT COUNT(*) FILTER (WHERE ${results.camp}='wolf') AS wolf,
      COUNT(*) FILTER (WHERE ${results.camp}='god') AS god,
      COUNT(*) FILTER (WHERE ${results.camp}='villager') AS villager,
      COUNT(*) FILTER (WHERE ${results.camp}='third') AS third,
      (SELECT MIN(${results.settledAt}) FROM ${results}
       WHERE ${results.userId}=${userId} AND ${results.settledAt}>${cutoff}) AS nextSettledAt
    FROM ${results} WHERE ${results.userId}=${userId} AND ${results.settledAt}<=${cutoff}
    UNION ALL
    SELECT COUNT(*) FILTER (WHERE team='wolf'), COUNT(*) FILTER (WHERE team='god'),
      COUNT(*) FILTER (WHERE team='villager'), COUNT(*) FILTER (WHERE team='third'),
      (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', MIN(completed_at)/1000.0, 'unixepoch')
       FROM game_match_players WHERE user_id=${userId} AND game_type='werewolf'
         AND completed_at>${cutoffMs} AND new_xp IS NOT NULL)
    FROM game_match_players WHERE user_id=${userId} AND game_type='werewolf'
      AND completed_at<=${cutoffMs} AND new_xp IS NOT NULL
    UNION ALL
    SELECT ${legacy.wolfCount},${legacy.godCount},${legacy.villagerCount},${legacy.thirdCount},NULL
    FROM ${legacy} WHERE ${legacy.userId}=${userId}
  `);
  const counts: Record<keyof WerewolfCampStats['counts'], number> = {
    wolf: 0,
    god: 0,
    villager: 0,
    third: 0,
  };
  let nextVisibilityAt: number | null = null;
  for (const row of z.array(rowSchema).parse(rawRows)) {
    counts.wolf += row.wolf;
    counts.god += row.god;
    counts.villager += row.villager;
    counts.third += row.third;
    if (row.nextSettledAt !== null) {
      const visibleAt = Date.parse(row.nextSettledAt) + WEREWOLF_VISIBILITY_DELAY_MS;
      nextVisibilityAt =
        nextVisibilityAt === null ? visibleAt : Math.min(nextVisibilityAt, visibleAt);
    }
  }
  const total = counts.wolf + counts.god + counts.villager + counts.third;
  return { gameType: 'werewolf', campStats: { total, counts }, nextVisibilityAt };
}
