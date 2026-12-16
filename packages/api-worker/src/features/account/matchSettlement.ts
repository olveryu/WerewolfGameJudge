import type { MatchHistory } from '@game-judge/game-engine/platform/engine';
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import { createSeededRng } from '@game-judge/game-engine/platform/random';
import { getLevel, rollXp, XP_BASE, XP_RANDOM_BASE } from '@game-judge/game-engine/product/growth';
import {
  DAILY_COMPLETION_GOLDEN_PACKS,
  GAME_COMPLETION_REWARDS,
  GAME_NORMAL_PACKS,
} from '@game-judge/game-engine/product/rewards';
import { z } from 'zod';

import type { GameStatsSettlement } from './settleGameRewards';
import {
  compareUserIds,
  LEVEL_FROM_NEW_XP_SQL,
  LEVEL_UP_GOLDEN_PACKS_SQL,
  levelUpGoldenPacks,
} from './settlementLedger';

export const WEREWOLF_VISIBILITY_DELAY_MS = 2 * 60 * 60 * 1000;

const rewardResultSchema = z.strictObject({
  userId: z.string().min(1),
  xpEarned: z.number().int().nonnegative(),
  newXp: z.number().int().nonnegative(),
  previousLevel: z.number().int().nonnegative(),
  newLevel: z.number().int().nonnegative(),
  normalPacksEarned: z.number().int().nonnegative(),
  goldenPacksEarned: z.number().int().nonnegative(),
  statsApplied: z.literal(1),
});

function xpRng(settlementId: string, userId: string) {
  return createSeededRng(JSON.stringify([settlementId, userId, 'xp']));
}

const matchRewardSchema = rewardResultSchema.extend({ seat: z.int().nonnegative() });

function appliedReward(
  { statsApplied: _applied, ...result }: z.infer<typeof rewardResultSchema>,
  settlementId: string,
) {
  if (getLevel(result.newXp) !== result.newLevel)
    throw new Error(`[FAIL-FAST] Reward level mismatch for settlement ${settlementId}`);
  return result;
}

export function readAppliedRewards(rows: unknown, settlementId: string) {
  return z
    .array(rewardResultSchema)
    .parse(rows)
    .map((row) => appliedReward(row, settlementId));
}

// Both ledger generations count on the cutover day, including delayed pre-cutover deliveries.
export function dailyCompletionsSql(user: string, game: string, timestamp: string) {
  const start = `(${timestamp} - (${timestamp} + 28800000) % 86400000)`;
  return `(
    (SELECT COUNT(*) FROM product_game_reward_results old
      WHERE old.user_id=${user} AND old.game_type=${game} AND old.reward_kind='completion'
        AND old.reward_date=date(${timestamp}/1000,'unixepoch','+8 hours'))
    + (SELECT COUNT(*) FROM game_match_players prior
      WHERE prior.user_id=${user} AND prior.game_type=${game} AND prior.new_xp IS NOT NULL
        AND prior.completed_at>=${start} AND prior.completed_at<${start}+86400000)
  )`;
}

interface MatchInput {
  readonly gameType: keyof typeof GAME_COMPLETION_REWARDS | 'werewolf';
  readonly settlementId: string;
  readonly roomCode: string;
  readonly completedAt: number;
  readonly finishedAt?: number;
  readonly history: MatchHistory;
  readonly participantUserIds: readonly string[];
}

export async function settleMatch<T extends { readonly userId: string }>(
  db: D1Database,
  input: MatchInput,
  stats?: GameStatsSettlement<T>,
) {
  const { gameType, history, settlementId, roomCode, completedAt, participantUserIds } = input;
  const werewolf = gameType === 'werewolf';
  const finishedAt = input.finishedAt ?? completedAt;
  const policy = gameType === 'werewolf' ? null : GAME_COMPLETION_REWARDS[gameType];
  const eligible = new Set(participantUserIds);
  const seated = new Map(history.players.map((p) => [p.userId, p.seat]));
  if (!settlementId || !roomCode || !Number.isSafeInteger(completedAt) || completedAt < 0) {
    throw new Error(`[FAIL-FAST] Invalid ${gameType} settlement identity or completion time`);
  }
  if (
    !history.players.length ||
    seated.size !== history.players.length ||
    new Set(history.players.map((p) => p.seat)).size !== seated.size ||
    eligible.size !== participantUserIds.length ||
    participantUserIds.some((id) => !seated.has(id)) ||
    (!werewolf &&
      (!stats ||
        stats.facts.length !== eligible.size ||
        stats.facts.some((fact, i) => fact.userId !== participantUserIds[i])))
  ) {
    throw new Error(
      `[FAIL-FAST] Invalid ${gameType} roster or stats for settlement ${settlementId}`,
    );
  }
  const fingerprint = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(
      canonicalJson({
        roomCode,
        gameType,
        history,
        participantUserIds,
        stats: stats?.facts ?? null,
        // Werewolf's settlement time is assigned on first delivery, never recomputed on replay.
        finishedAt,
      }),
    ),
  );
  const players = history.players.map((player) => ({
    ...player,
    eligible: eligible.has(player.userId),
    roll: werewolf ? xpRng(settlementId, player.userId)() : null,
  }));
  const xp =
    policy === null
      ? `${XP_BASE}+CAST(json_extract(player,'$.roll')*(${XP_RANDOM_BASE + 1}+previous_level) AS INTEGER)`
      : `${policy.xpEarned}`;
  const daily =
    policy === null
      ? '0'
      : `CASE WHEN ${dailyCompletionsSql('o.uid', 'o.game_type', 'o.completed_at')}=${policy.dailyCompletionTarget - 1}
    THEN ${DAILY_COMPLETION_GOLDEN_PACKS} ELSE 0 END`;
  const trackTime = werewolf ? ', settled_at' : '';
  const updateTime = werewolf ? 'settled_at=excluded.settled_at,' : '';
  const batch = [
    db
      .prepare(
        `INSERT INTO game_matches
      (effect_id,fingerprint,game_type,room_code,player_count,completed_at,visible_at,practice)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(effect_id) DO UPDATE SET fingerprint=excluded.fingerprint
      WHERE fingerprint<>excluded.fingerprint`,
      )
      .bind(
        settlementId,
        fingerprint,
        gameType,
        roomCode,
        players.length,
        completedAt,
        completedAt + (werewolf ? WEREWOLF_VISIBILITY_DELAY_MS : 0),
        Number(history.practice),
      ),
    // Resolve frozen IDs in the transaction. Prefer the surviving account's own seat,
    // then the first merged seat. Unknown IDs still fail the foreign key.
    db
      .prepare(
        `WITH roster AS (
      SELECT m.id, m.completed_at, m.game_type, m.practice, j.value AS player,
        a.target_id IS NOT NULL AS merged,
        CASE WHEN a.target_id IS NULL THEN json_extract(j.value,'$.userId')
          WHEN NOT EXISTS (
            SELECT 1 FROM json_each(?2) other
            LEFT JOIN game_account_merges b ON b.source_id=json_extract(other.value,'$.userId')
            WHERE json_extract(other.value,'$.userId')=a.target_id
              OR (b.target_id=a.target_id AND other.key<j.key)
          ) THEN a.target_id END AS owner_id
      FROM game_matches m CROSS JOIN json_each(?2) j
      LEFT JOIN game_account_merges a ON a.source_id=json_extract(j.value,'$.userId')
      WHERE m.effect_id=?1 AND m.applied=0
    ), current_stats AS (
      SELECT r.id, r.completed_at, r.game_type, r.player,
        CASE WHEN u.is_anonymous=1 OR (NOT r.merged AND u.guest_until_ms>?3) THEN NULL ELSE r.owner_id END AS uid,
        CASE WHEN u.is_anonymous=0 AND (r.merged OR u.guest_until_ms IS NULL OR u.guest_until_ms<=?3)
          AND r.practice=0 AND json_extract(r.player,'$.eligible')
          THEN COALESCE(s.xp,0) END AS previous_xp,
        CASE WHEN u.is_anonymous=0 AND (r.merged OR u.guest_until_ms IS NULL OR u.guest_until_ms<=?3)
          AND r.practice=0 AND json_extract(r.player,'$.eligible')
          THEN COALESCE(s.level,0) END AS previous_level
      FROM roster r LEFT JOIN users u ON u.id=r.owner_id
      LEFT JOIN user_stats s ON s.user_id=u.id
    ), earned AS (
      SELECT *, CASE WHEN previous_xp IS NOT NULL THEN ${xp} END AS xp_earned FROM current_stats
    ), leveled AS (
      SELECT *, previous_xp+xp_earned AS new_xp FROM earned
    ), outcome AS (
      SELECT *, CASE ${LEVEL_FROM_NEW_XP_SQL} END AS new_level FROM leveled
    )
    INSERT INTO game_match_players (match_id,seat,user_id,game_type,completed_at,role_id,team,outcome,score,details,
      previous_xp,xp_earned,new_xp,previous_level,new_level,normal_packs_earned,golden_packs_earned)
    SELECT id,json_extract(player,'$.seat'),uid,game_type,completed_at,
      json_extract(player,'$.role'),json_extract(player,'$.team'),json_extract(player,'$.outcome'),
      json_extract(player,'$.score'),json_extract(player,'$.details'),
      previous_xp,xp_earned,new_xp,previous_level,new_level,
      CASE WHEN new_xp IS NOT NULL THEN ${GAME_NORMAL_PACKS} END,
      CASE WHEN new_xp IS NOT NULL THEN ${LEVEL_UP_GOLDEN_PACKS_SQL}+${daily} END FROM outcome o`,
      )
      .bind(settlementId, JSON.stringify(players), finishedAt),
    db
      .prepare(
        `INSERT INTO user_stats
      (user_id,xp,level,games_played,normal_packs,golden_packs,updated_at${trackTime})
      SELECT p.user_id,p.new_xp,p.new_level,1,p.normal_packs_earned,p.golden_packs_earned,?2${werewolf ? ',?2' : ''}
      FROM game_matches m JOIN game_match_players p ON p.match_id=m.id
      WHERE m.effect_id=?1 AND m.applied=0 AND p.new_xp IS NOT NULL
      ON CONFLICT(user_id) DO UPDATE SET xp=excluded.xp,level=excluded.level,
        games_played=user_stats.games_played+1,normal_packs=user_stats.normal_packs+excluded.normal_packs,
        golden_packs=user_stats.golden_packs+excluded.golden_packs,version=user_stats.version+1,
        ${updateTime}updated_at=excluded.updated_at`,
      )
      .bind(settlementId, new Date(werewolf ? completedAt : Date.now()).toISOString()),
  ];
  if (stats && !history.practice) {
    for (const fact of stats.facts) {
      const seat = seated.get(fact.userId);
      if (seat === undefined) throw new Error('[FAIL-FAST] Missing match stats seat');
      batch.push(stats.createStatement(db, settlementId, fact, seat));
    }
  }
  const results = await db.batch([
    ...batch,
    db
      .prepare(`UPDATE game_matches SET applied=1 WHERE effect_id=? AND applied=0`)
      .bind(settlementId),
    db
      .prepare(
        `SELECT p.seat,p.user_id AS userId,p.xp_earned AS xpEarned,p.new_xp AS newXp,
        p.new_level AS newLevel,p.previous_level AS previousLevel,p.normal_packs_earned AS normalPacksEarned,
        p.golden_packs_earned AS goldenPacksEarned,m.applied AS statsApplied
      FROM game_matches m JOIN game_match_players p ON p.match_id=m.id
      WHERE m.effect_id=? AND p.user_id IS NOT NULL AND p.new_xp IS NOT NULL`,
      )
      .bind(settlementId),
  ]);
  const rows = z.array(matchRewardSchema).parse(results[results.length - 1].results);
  const rewards = rows.map(({ seat, ...row }) => {
    const reward = appliedReward(row, settlementId);
    if (werewolf) {
      // The reward seed belongs to the frozen seat, even after an account merge.
      const player = players.find((p) => p.seat === seat);
      if (
        !player ||
        reward.xpEarned !== rollXp(reward.previousLevel, xpRng(settlementId, player.userId)) ||
        reward.normalPacksEarned !== GAME_NORMAL_PACKS ||
        reward.goldenPacksEarned !== levelUpGoldenPacks(reward.previousLevel, reward.newLevel)
      )
        throw new Error(
          `[FAIL-FAST] Inconsistent Werewolf reward for match ${settlementId}, seat ${seat}`,
        );
    }
    return reward;
  });
  return rewards.sort(compareUserIds);
}
