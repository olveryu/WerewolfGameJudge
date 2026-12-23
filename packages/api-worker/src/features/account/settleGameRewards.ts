/** Product reward ledger: one atomic D1 batch, immutable replay, and shared account balances. */

import type { MatchHistory } from '@game-judge/game-engine/platform/engine';
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import {
  DAILY_COMPLETION_GOLDEN_PACKS,
  GAME_COMPLETION_REWARDS,
  GAME_NORMAL_PACKS,
  getMvpGoldenPacks,
} from '@game-judge/game-engine/product/rewards';
import { z } from 'zod';

import type { Env } from '../../env';
import type { WorkerEffectRoomIdentity } from '../../platform/gameModules/runtimeGameModule';
import { dailyCompletionsSql, readAppliedRewards, settleMatch } from './matchSettlement';
import {
  compareUserIds,
  createApplyStatsStatement,
  createMarkStatsAppliedStatement,
  LEVEL_FROM_NEW_XP_SQL,
  LEVEL_UP_GOLDEN_PACKS_SQL,
  MERGED_RECIPIENT_SQL,
  PACKS_FROM_RESULT_SQL,
} from './settlementLedger';

export const gameCompletionPayloadSchema = z.strictObject({
  roundId: z.string().min(1),
  completedAt: z.number().int().nonnegative(),
  participantUserIds: z.array(z.string().min(1)).readonly(),
});

interface RewardIdentity {
  readonly settlementId: string;
  readonly completedAt: number;
  readonly participantUserIds: readonly string[];
}

type GameRewardPolicy =
  | { readonly kind: 'completion'; readonly gameType: keyof typeof GAME_COMPLETION_REWARDS }
  | { readonly kind: 'mvp'; readonly gameType: 'werewolf'; readonly humanPlayerCount: number };

export type GameRewardInput = RewardIdentity & GameRewardPolicy;

export interface GameStatsSettlement<T extends { readonly userId: string }> {
  readonly facts: readonly T[];
  createStatement(
    db: D1Database,
    settlementId: string,
    fact: T,
    matchSeat?: number,
  ): D1PreparedStatement;
}

function insertResult(db: D1Database, input: GameRewardInput, userId: string): D1PreparedStatement {
  const policy = input.kind === 'completion' ? GAME_COMPLETION_REWARDS[input.gameType] : null;
  const mvpPacks = input.kind === 'mvp' ? getMvpGoldenPacks(input.humanPlayerCount) : 0;
  const recipient = input.kind === 'mvp' ? MERGED_RECIPIENT_SQL : '?2';
  return db
    .prepare(
      `
    WITH current_stats AS (
      SELECT COALESCE((SELECT xp FROM user_stats WHERE user_id = ${recipient}), 0) AS previous_xp,
        COALESCE((SELECT level FROM user_stats WHERE user_id = ${recipient}), 0) AS previous_level
    ), earned AS (
      SELECT previous_xp, previous_level, previous_xp + ?6 AS new_xp FROM current_stats
    ), leveled AS (
      SELECT *, CASE ${LEVEL_FROM_NEW_XP_SQL} END AS new_level FROM earned
    )
    INSERT INTO product_game_reward_results (
      settlement_id, user_id, game_type, reward_kind, reward_date,
      previous_xp, xp_earned, new_xp, previous_level, new_level,
      normal_draws_earned, golden_draws_earned, normal_packs_earned, golden_packs_earned,
      stats_applied
    )
    SELECT ?1, ${recipient}, ?3, ?4, date(?5 / 1000, 'unixepoch', '+8 hours'),
      previous_xp, ?6, new_xp, previous_level, new_level, 0, 0, ?7,
      ?8 + ${LEVEL_UP_GOLDEN_PACKS_SQL}
      + CASE WHEN ?4 = 'completion' AND ${dailyCompletionsSql('?2', '?3', '?5')} = ?9 - 1 THEN ?10 ELSE 0 END, 0
    FROM leveled WHERE EXISTS (SELECT 1 FROM users WHERE id = ${recipient} AND is_anonymous = 0
      AND (guest_until_ms IS NULL OR guest_until_ms <= ?5 OR id <> ?2))
      AND EXISTS (SELECT 1 FROM product_game_reward_claims WHERE id = ?1 AND is_settled = 0)
      AND NOT EXISTS (SELECT 1 FROM product_game_reward_results WHERE settlement_id = ?1 AND user_id = ${recipient})
  `,
    )
    .bind(
      input.settlementId,
      userId,
      input.gameType,
      input.kind,
      input.completedAt,
      policy === null ? 0 : policy.xpEarned,
      policy === null ? 0 : GAME_NORMAL_PACKS,
      mvpPacks,
      policy === null ? 0 : policy.dailyCompletionTarget,
      DAILY_COMPLETION_GOLDEN_PACKS,
    );
}

/** Settle a server-authored round once; retries return its original committed rewards. */
export async function settleGameRewards<T extends { readonly userId: string }>(
  db: D1Database,
  input: GameRewardInput,
  gameStats?: GameStatsSettlement<T>,
) {
  if (!input.settlementId || !Number.isSafeInteger(input.completedAt) || input.completedAt < 0) {
    throw new Error('[FAIL-FAST] Invalid game reward identity');
  }
  const participantUserIds = input.participantUserIds.toSorted();
  if (
    new Set(participantUserIds).size !== participantUserIds.length ||
    participantUserIds.some((userId) => !userId)
  ) {
    throw new Error('[FAIL-FAST] Invalid game reward roster');
  }
  if (input.kind === 'mvp' && participantUserIds.length !== 1) {
    throw new Error('[FAIL-FAST] MVP requires exactly one recipient');
  }
  const facts = gameStats?.facts.toSorted(compareUserIds);
  if (
    facts !== undefined &&
    (facts.length !== participantUserIds.length ||
      facts.some((fact, index) => fact.userId !== participantUserIds[index]))
  ) {
    throw new Error('[FAIL-FAST] Game stats roster mismatch');
  }
  const inputJson = canonicalJson({
    ...input,
    participantUserIds,
    ...(facts === undefined ? {} : { stats: facts }),
  });
  const statements = [
    db
      .prepare(
        `
    INSERT INTO product_game_reward_claims (id, input_json) VALUES (?1, ?2)
    ON CONFLICT (id) DO UPDATE SET input_json =
      CASE WHEN input_json = excluded.input_json THEN input_json ELSE NULL END
  `,
      )
      .bind(input.settlementId, inputJson),
  ];
  for (const [index, userId] of participantUserIds.entries()) {
    statements.push(
      insertResult(db, input, userId),
      createApplyStatsStatement(db, {
        resultsTable: 'product_game_reward_results',
        keyColumn: 'settlement_id',
        settlementKey: input.settlementId,
        userId,
        gamesPlayedSql: "CASE WHEN reward_kind = 'completion' THEN 1 ELSE 0 END",
        trackSettledAt: false,
        resolveMergedUser: input.kind === 'mvp',
      }),
    );
    if (gameStats !== undefined && facts !== undefined) {
      statements.push(gameStats.createStatement(db, input.settlementId, facts[index]));
    }
    statements.push(
      createMarkStatsAppliedStatement(db, {
        resultsTable: 'product_game_reward_results',
        keyColumn: 'settlement_id',
        settlementKey: input.settlementId,
        userId,
        onlyUnapplied: false,
        resolveMergedUser: input.kind === 'mvp',
      }),
    );
  }
  const read = db
    .prepare(
      `SELECT user_id AS userId, xp_earned AS xpEarned, new_xp AS newXp,
    previous_level AS previousLevel, new_level AS newLevel,
    ${PACKS_FROM_RESULT_SQL.normal} AS normalPacksEarned,
    ${PACKS_FROM_RESULT_SQL.golden} AS goldenPacksEarned, stats_applied AS statsApplied
    FROM product_game_reward_results WHERE settlement_id = ?1 ORDER BY user_id`,
    )
    .bind(input.settlementId);
  statements.push(
    db
      .prepare('UPDATE product_game_reward_claims SET is_settled = 1 WHERE id = ?1')
      .bind(input.settlementId),
    read,
  );
  const batches = await db.batch(statements);
  return readAppliedRewards(batches[batches.length - 1].results, input.settlementId);
}

function gameRewardSettlementId(
  room: Pick<WorkerEffectRoomIdentity, 'roomId' | 'creationId'>,
  gameType: GameType,
  roundId: string,
  kind: GameRewardPolicy['kind'],
): string {
  return canonicalJson([room.roomId, room.creationId, gameType, roundId, kind]);
}

/** Read the commit marker for this exact round, independent of the visible history window. */
export async function readMatchSettlementStatus(
  db: D1Database,
  gameType: GameType,
  roomId: string,
  roundId: string,
): Promise<'pending' | 'settled' | null> {
  const creationId = await db
    .prepare('SELECT creation_id FROM rooms WHERE id = ? AND game_type = ?')
    .bind(roomId, gameType)
    .first<string>('creation_id');
  if (creationId === null) return null;
  const settlementId = gameRewardSettlementId(
    { roomId, creationId },
    gameType,
    roundId,
    'completion',
  );
  const applied = await db
    .prepare('SELECT applied FROM game_matches WHERE effect_id = ?')
    .bind(settlementId)
    .first<number>('applied');
  return applied === 1 ? 'settled' : 'pending';
}

/** Deliver completion or MVP results through the existing durable account inbox. */
export async function publishGameRewards<T extends { readonly userId: string }>(
  reward: Omit<RewardIdentity, 'settlementId'> &
    GameRewardPolicy & { readonly roundId: string; readonly history?: MatchHistory },
  context: {
    readonly bindings: Pick<Env, 'DB'>;
    readonly roomIdentity: WorkerEffectRoomIdentity;
    readonly createdRevision: number;
    publishUserEvent(userId: string, eventId: string, message: object): Promise<void>;
  },
  gameStats?: GameStatsSettlement<T>,
): Promise<void> {
  const settlementId = gameRewardSettlementId(
    context.roomIdentity,
    reward.gameType,
    reward.roundId,
    reward.kind,
  );
  const input: GameRewardInput = { ...reward, settlementId };
  const results =
    reward.kind === 'completion' && reward.history
      ? await settleMatch(
          context.bindings.DB,
          {
            settlementId,
            gameType: reward.gameType,
            roomCode: context.roomIdentity.roomCode,
            completedAt: reward.completedAt,
            history: reward.history,
            participantUserIds: reward.participantUserIds,
          },
          gameStats,
        )
      : await settleGameRewards(context.bindings.DB, input, gameStats);
  for (const { userId, ...result } of results) {
    const eventId = canonicalJson([settlementId, userId]);
    await context.publishUserEvent(userId, eventId, {
      type: 'SETTLE_RESULT',
      eventId,
      gameType: input.gameType,
      settlementId,
      endedRevision: context.createdRevision,
      ...result,
    });
  }
}
