/**
 * Shared write base for the two settlement paths (AU-43).
 *
 * settleGameRewards (six games + Werewolf MVP) and the Werewolf
 * settleGameResults own different identity models — a claims-table row whose
 * conflicting replay poisons the input, versus a participant fingerprint
 * verified on read-back — so claim, result insertion, and read-back stay with
 * each path. What is identical is the ledger write shape both paths commit:
 * the level-from-XP CASE expression, the level-up golden-pack expression, the
 * user_stats upsert that applies a settled result row exactly once, and the
 * stats_applied mark. Those live here so the two paths cannot drift apart.
 */

import { LEVEL_PROGRESSION_SEGMENTS } from '@game-judge/game-engine/product/growth';
import { LEVEL_UP_GOLDEN_PACKS } from '@game-judge/game-engine/product/rewards';

export function compareUserIds(
  left: { readonly userId: string },
  right: { readonly userId: string },
) {
  if (left.userId < right.userId) return -1;
  if (left.userId > right.userId) return 1;
  return 0;
}

/** SQL CASE fragment mapping a `new_xp` column value to its level. */
export const LEVEL_FROM_NEW_XP_SQL = LEVEL_PROGRESSION_SEGMENTS.map((segment, index) => {
  const next = LEVEL_PROGRESSION_SEGMENTS[index + 1];
  const expression = `${segment.startingLevel} + CAST((new_xp - ${segment.startingXp}) / ${segment.xpPerLevel} AS INTEGER)`;
  return next === undefined
    ? `ELSE ${expression}`
    : `WHEN new_xp < ${next.startingXp} THEN ${expression}`;
}).join(' ');

/**
 * SQL expression for the golden packs a level-up earns: `LEVEL_UP_GOLDEN_PACKS` for every level
 * gained between the `previous_level` and `new_level` columns, none without a level-up. Like
 * `LEVEL_FROM_NEW_XP_SQL`, the rule's value is written into the SQL so no caller binds it. The
 * write computes it in SQL because the levels are computed there; `levelUpGoldenPacks` is the same
 * rule for a read-back, and settlementLedger.test.ts runs both over the same level pairs.
 */
export const LEVEL_UP_GOLDEN_PACKS_SQL = `CASE WHEN new_level > previous_level THEN (new_level - previous_level) * ${LEVEL_UP_GOLDEN_PACKS} ELSE 0 END`;

/** The golden packs a level-up earns, as `LEVEL_UP_GOLDEN_PACKS_SQL` computes them in the write. */
export function levelUpGoldenPacks(previousLevel: number, newLevel: number): number {
  return newLevel > previousLevel ? (newLevel - previousLevel) * LEVEL_UP_GOLDEN_PACKS : 0;
}

interface SettlementLedgerWriteOptions {
  readonly resolveMergedUser?: boolean;
  readonly resultsTable: 'product_game_reward_results' | 'game_settlement_results';
  readonly keyColumn: 'settlement_id' | 'effect_id';
  readonly settlementKey: string;
  readonly userId: string;
}

export const MERGED_RECIPIENT_SQL =
  'COALESCE((SELECT target_id FROM game_account_merges WHERE source_id=?2), ?2)';

/** Source row shared by reward balances and game-owned cumulative statistics. */
const UNAPPLIED_PRODUCT_REWARD_SQL =
  'SELECT 1 FROM product_game_reward_results WHERE settlement_id = ?1 AND user_id = ?2 AND stats_applied = 0 AND EXISTS (SELECT 1 FROM product_game_reward_claims WHERE id = ?1 AND is_settled = 0)';

/**
 * Increment a game-owned cumulative row only while its reward result is unapplied.
 * Column and table names are static, game-owned SQL identifiers, never request input.
 */
export function createGameStatsStatement(
  db: D1Database,
  settlementId: string,
  userId: string,
  table: string,
  key: Readonly<Record<string, string>>,
  increments: Readonly<Record<string, number>>,
  matchSeat?: number,
): D1PreparedStatement {
  const keys = Object.keys(key);
  const columns = Object.keys(increments);
  const values = [...Object.values(key), ...Object.values(increments)];
  const placeholders = values.map((_, index) => `?${index + 3}`);
  const source =
    matchSeat === undefined
      ? `SELECT ?2, ${placeholders.join(', ')} WHERE EXISTS (${UNAPPLIED_PRODUCT_REWARD_SQL})`
      : `SELECT p.user_id, ${placeholders.join(', ')}
         FROM game_matches m JOIN game_match_players p ON p.match_id = m.id
         WHERE m.effect_id = ?1 AND m.applied = 0 AND p.seat = ?2 AND p.new_xp IS NOT NULL`;
  const updates = columns.map((column) => `${column} = ${table}.${column} + excluded.${column}`);
  return db
    .prepare(
      `INSERT INTO ${table} (user_id, ${[...keys, ...columns].join(', ')})
       ${source}
       ON CONFLICT (user_id${keys.map((column) => `, ${column}`).join('')})
       DO UPDATE SET ${updates.join(', ')}`,
    )
    .bind(settlementId, matchSeat ?? userId, ...values);
}

/**
 * The one answer to "how many packs did this result row grant", for both the balance it applies
 * and every replay that reports it. Pack-era rows carry packs and 0 tickets; a ticket-era row
 * converts its tickets at migration 0099's 5:1 rate, rounded up — the rate 0099 applies to
 * balances and to pending SETTLE_RESULT inbox events.
 */
export const PACKS_FROM_RESULT_SQL = {
  normal: '(normal_packs_earned + (normal_draws_earned + 4) / 5)',
  golden: '(golden_packs_earned + (golden_draws_earned + 4) / 5)',
} as const;

/**
 * Upsert user_stats from one unapplied result row. `gamesPlayedSql` is the
 * games_played value expression in the source row's terms; `trackSettledAt`
 * selects the Werewolf shape, whose user_stats rows also carry settled_at.
 */
export function createApplyStatsStatement(
  db: D1Database,
  options: SettlementLedgerWriteOptions & {
    readonly gamesPlayedSql: string;
    readonly trackSettledAt: boolean;
  },
): D1PreparedStatement {
  const settledAtColumn = options.trackSettledAt ? ', settled_at' : '';
  const settledAtValue = options.trackSettledAt ? ', settled_at' : '';
  const updatedAtValue = options.trackSettledAt ? 'settled_at' : "datetime('now')";
  const settledAtUpdate = options.trackSettledAt ? 'settled_at = excluded.settled_at, ' : '';
  const unsettledClaim =
    options.resultsTable === 'product_game_reward_results'
      ? ' AND EXISTS (SELECT 1 FROM product_game_reward_claims WHERE id = ?1 AND is_settled = 0)'
      : '';
  return db
    .prepare(
      `
    INSERT INTO user_stats (user_id, xp, level, games_played, normal_packs, golden_packs${settledAtColumn}, updated_at)
    SELECT user_id, new_xp, new_level, ${options.gamesPlayedSql},
      ${PACKS_FROM_RESULT_SQL.normal}, ${PACKS_FROM_RESULT_SQL.golden}${settledAtValue}, ${updatedAtValue}
    FROM ${options.resultsTable} WHERE ${options.keyColumn} = ?1 AND user_id = ${options.resolveMergedUser ? MERGED_RECIPIENT_SQL : '?2'} AND stats_applied = 0${unsettledClaim}
    ON CONFLICT (user_id) DO UPDATE SET
      xp = excluded.xp, level = excluded.level,
      games_played = user_stats.games_played + excluded.games_played,
      normal_packs = user_stats.normal_packs + excluded.normal_packs,
      golden_packs = user_stats.golden_packs + excluded.golden_packs,
      version = user_stats.version + 1, ${settledAtUpdate}updated_at = excluded.updated_at
  `,
    )
    .bind(options.settlementKey, options.userId);
}

/** Mark one result row's stats as applied; `onlyUnapplied` guards the update. */
export function createMarkStatsAppliedStatement(
  db: D1Database,
  options: SettlementLedgerWriteOptions & { readonly onlyUnapplied: boolean },
): D1PreparedStatement {
  const guard = options.onlyUnapplied ? ' AND stats_applied = 0' : '';
  const unsettledClaim =
    options.resultsTable === 'product_game_reward_results'
      ? ' AND EXISTS (SELECT 1 FROM product_game_reward_claims WHERE id = ?1 AND is_settled = 0)'
      : '';
  return db
    .prepare(
      `UPDATE ${options.resultsTable} SET stats_applied = 1 WHERE ${options.keyColumn} = ?1 AND user_id = ${options.resolveMergedUser ? MERGED_RECIPIENT_SQL : '?2'}${guard}${unsettledClaim}`,
    )
    .bind(options.settlementKey, options.userId);
}
