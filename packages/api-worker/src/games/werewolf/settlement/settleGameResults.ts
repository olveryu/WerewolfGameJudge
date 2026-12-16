/**
 * Persist Werewolf growth settlement as an effect-idempotent D1 transaction.
 *
 * The settlement-result ledger is the recovery boundary: retries return the exact
 * committed rewards instead of generating rewards or updating user stats again.
 */

import type { WerewolfGameEndedEffect } from '@game-judge/game-engine/games/werewolf/public';
import { type CampBucket, getRoleCamp } from '@game-judge/game-engine/games/werewolf/public';
import { createSeededRng } from '@game-judge/game-engine/platform/random';
import { getLevel, rollXp, XP_BASE, XP_RANDOM_BASE } from '@game-judge/game-engine/product/growth';
import { GAME_NORMAL_PACKS } from '@game-judge/game-engine/product/rewards';

import { settleMatch } from '../../../features/account/matchSettlement';
import {
  compareUserIds,
  createApplyStatsStatement,
  createMarkStatsAppliedStatement,
  LEVEL_FROM_NEW_XP_SQL,
  LEVEL_UP_GOLDEN_PACKS_SQL,
  levelUpGoldenPacks,
  PACKS_FROM_RESULT_SQL,
} from '../../../features/account/settlementLedger';
import { createLogger } from '../../../platform/observability/logger';
import type { gameSettlementResults } from '../dbSchema';

const log = createLogger('werewolf-settlement');

const MIN_HUMAN_PLAYERS = 6;
const LEGACY_MAX_LEVEL = 51;

interface SettlementEnv {
  DB: D1Database;
}

interface HumanParticipant {
  readonly userId: string;
  readonly camp: CampBucket;
}

type GameSettlementResult = typeof gameSettlementResults.$inferSelect;

interface StoredSettlementResultRow {
  effect_id: GameSettlementResult['effectId'];
  user_id: GameSettlementResult['userId'];
  room_code: GameSettlementResult['roomCode'];
  participant_fingerprint: GameSettlementResult['participantFingerprint'];
  camp: GameSettlementResult['camp'];
  previous_xp: GameSettlementResult['previousXp'];
  xp_earned: GameSettlementResult['xpEarned'];
  new_xp: GameSettlementResult['newXp'];
  previous_level: GameSettlementResult['previousLevel'];
  new_level: GameSettlementResult['newLevel'];
  normal_draws_earned: GameSettlementResult['normalDrawsEarned'];
  golden_draws_earned: GameSettlementResult['goldenDrawsEarned'];
  normal_packs_earned: GameSettlementResult['normalPacksEarned'];
  golden_packs_earned: GameSettlementResult['goldenPacksEarned'];
  /** `PACKS_FROM_RESULT_SQL`: the packs the row granted, ticket-era rows converted. */
  normal_packs_granted: number;
  golden_packs_granted: number;
  stats_applied: GameSettlementResult['statsApplied'];
  settled_at: GameSettlementResult['settledAt'];
}

/** Settlement result for one registered player. */
export interface PlayerSettleResult {
  userId: string;
  xpEarned: number;
  newXp: number;
  newLevel: number;
  previousLevel: number;
  normalPacksEarned: number;
  goldenPacksEarned: number;
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`[FAIL-FAST] ${field} must be a non-empty string`);
  }
  return value;
}

function requireNonNegativeInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`[FAIL-FAST] ${field} must be a non-negative integer`);
  }
  return value;
}

function isRecordedNewLevelValid(previousLevel: number, newLevel: number, newXp: number): boolean {
  const calculatedNewLevel = getLevel(newXp);
  return (
    newLevel === calculatedNewLevel ||
    (previousLevel === LEGACY_MAX_LEVEL &&
      newLevel === LEGACY_MAX_LEVEL &&
      calculatedNewLevel > LEGACY_MAX_LEVEL)
  );
}

function requireCamp(value: unknown): CampBucket {
  if (value === 'wolf' || value === 'god' || value === 'villager' || value === 'third') {
    return value;
  }
  throw new Error('[FAIL-FAST] game_settlement_results.camp is invalid');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function createRewardRng(effectId: string, userId: string, reward: string) {
  return createSeededRng(JSON.stringify([effectId, userId, reward]));
}

function collectHumanParticipants(effect: WerewolfGameEndedEffect): readonly HumanParticipant[] {
  const seenUserIds = new Set<string>();
  const humans: HumanParticipant[] = [];

  for (const participant of effect.payload.participants) {
    if (seenUserIds.has(participant.userId)) {
      throw new Error(
        `[FAIL-FAST] Werewolf settlement contains duplicate participant ${participant.userId}`,
      );
    }
    seenUserIds.add(participant.userId);
    humans.push({ userId: participant.userId, camp: getRoleCamp(participant.role) });
  }

  return humans.sort(compareUserIds);
}

async function createParticipantFingerprint(effect: WerewolfGameEndedEffect): Promise<string> {
  const participants = effect.payload.participants
    .toSorted(compareUserIds)
    .map(({ userId, role }) => ({ userId, role }));
  return sha256Hex(JSON.stringify({ roomCode: effect.payload.roomCode, participants }));
}

function createInsertResultStatement(
  db: D1Database,
  input: {
    readonly effectId: string;
    readonly roomCode: string;
    readonly participantFingerprint: string;
    readonly participant: HumanParticipant;
    readonly settledAt: string;
  },
): D1PreparedStatement {
  const xpRng = createRewardRng(input.effectId, input.participant.userId, 'xp');

  return db
    .prepare(
      `WITH current_stats AS (
        SELECT
          COALESCE((SELECT xp FROM user_stats WHERE user_id = ?2), 0) AS previous_xp,
          COALESCE((SELECT level FROM user_stats WHERE user_id = ?2), 0) AS previous_level
      ), reward AS (
        SELECT
          previous_xp,
          previous_level,
          ${XP_BASE} + CAST(?6 * (${XP_RANDOM_BASE + 1} + previous_level) AS INTEGER)
            AS xp_earned
        FROM current_stats
      ), leveled AS (
        SELECT
          previous_xp,
          previous_level,
          xp_earned,
          previous_xp + xp_earned AS new_xp
        FROM reward
      ), outcome AS (
        SELECT
          previous_xp,
          previous_level,
          xp_earned,
          new_xp,
          CASE ${LEVEL_FROM_NEW_XP_SQL} END AS new_level
        FROM leveled
      )
      INSERT INTO game_settlement_results (
        effect_id,
        user_id,
        room_code,
        participant_fingerprint,
        camp,
        previous_xp,
        xp_earned,
        new_xp,
        previous_level,
        new_level,
        normal_draws_earned,
        golden_draws_earned,
        normal_packs_earned,
        golden_packs_earned,
        stats_applied,
        settled_at
      )
      SELECT
        ?1,
        ?2,
        ?3,
        ?4,
        ?5,
        previous_xp,
        xp_earned,
        new_xp,
        previous_level,
        new_level,
        0,
        0,
        ?7,
        ${LEVEL_UP_GOLDEN_PACKS_SQL},
        0,
        ?8
      FROM outcome
      WHERE EXISTS (
        SELECT 1 FROM users WHERE id = ?2 AND is_anonymous = 0
      )
      ON CONFLICT (effect_id, user_id) DO NOTHING`,
    )
    .bind(
      input.effectId,
      input.participant.userId,
      input.roomCode,
      input.participantFingerprint,
      input.participant.camp,
      xpRng(),
      GAME_NORMAL_PACKS,
      input.settledAt,
    );
}

async function readSettlementResults(
  db: D1Database,
  effectId: string,
  effect: WerewolfGameEndedEffect,
  participantFingerprint: string,
  participantsByUserId: ReadonlyMap<string, HumanParticipant>,
): Promise<PlayerSettleResult[]> {
  const response = await db
    .prepare(
      `SELECT
        effect_id,
        user_id,
        room_code,
        participant_fingerprint,
        camp,
        previous_xp,
        xp_earned,
        new_xp,
        previous_level,
        new_level,
        normal_draws_earned,
        golden_draws_earned,
        normal_packs_earned,
        golden_packs_earned,
        ${PACKS_FROM_RESULT_SQL.normal} AS normal_packs_granted,
        ${PACKS_FROM_RESULT_SQL.golden} AS golden_packs_granted,
        stats_applied,
        settled_at
      FROM game_settlement_results
      WHERE effect_id = ?1
      ORDER BY user_id`,
    )
    .bind(effectId)
    .all<StoredSettlementResultRow>();

  const results: PlayerSettleResult[] = [];
  for (const row of response.results) {
    const storedEffectId = requireNonEmptyString(
      row.effect_id,
      'game_settlement_results.effect_id',
    );
    const userId = requireNonEmptyString(row.user_id, 'game_settlement_results.user_id');
    const roomCode = requireNonEmptyString(row.room_code, 'game_settlement_results.room_code');
    const storedFingerprint = requireNonEmptyString(
      row.participant_fingerprint,
      'game_settlement_results.participant_fingerprint',
    );
    const participant = participantsByUserId.get(userId);
    if (participant === undefined) {
      throw new Error(`[FAIL-FAST] Settlement result ${effectId} contains unknown user ${userId}`);
    }
    if (
      storedEffectId !== effectId ||
      roomCode !== effect.payload.roomCode ||
      storedFingerprint !== participantFingerprint ||
      requireCamp(row.camp) !== participant.camp
    ) {
      throw new Error(`[FAIL-FAST] Settlement result ${effectId} does not match its game effect`);
    }
    if (
      requireNonNegativeInteger(row.stats_applied, 'game_settlement_results.stats_applied') !== 1
    ) {
      throw new Error(`[FAIL-FAST] Settlement result ${effectId}/${userId} was not applied`);
    }

    const previousXp = requireNonNegativeInteger(
      row.previous_xp,
      'game_settlement_results.previous_xp',
    );
    const xpEarned = requireNonNegativeInteger(row.xp_earned, 'game_settlement_results.xp_earned');
    const newXp = requireNonNegativeInteger(row.new_xp, 'game_settlement_results.new_xp');
    const previousLevel = requireNonNegativeInteger(
      row.previous_level,
      'game_settlement_results.previous_level',
    );
    const newLevel = requireNonNegativeInteger(row.new_level, 'game_settlement_results.new_level');
    const normalDrawsEarned = requireNonNegativeInteger(
      row.normal_draws_earned,
      'game_settlement_results.normal_draws_earned',
    );
    const goldenDrawsEarned = requireNonNegativeInteger(
      row.golden_draws_earned,
      'game_settlement_results.golden_draws_earned',
    );
    const normalPacksEarned = requireNonNegativeInteger(
      row.normal_packs_earned,
      'game_settlement_results.normal_packs_earned',
    );
    const goldenPacksEarned = requireNonNegativeInteger(
      row.golden_packs_earned,
      'game_settlement_results.golden_packs_earned',
    );
    requireNonEmptyString(row.settled_at, 'game_settlement_results.settled_at');

    const expectedXp = rollXp(previousLevel, createRewardRng(effectId, userId, 'xp'));
    if (
      previousXp + xpEarned !== newXp ||
      !isRecordedNewLevelValid(previousLevel, newLevel, newXp) ||
      xpEarned !== expectedXp
    ) {
      throw new Error(`[FAIL-FAST] Settlement result ${effectId}/${userId} is inconsistent`);
    }
    // Every ticket-era row earned at least one normal ticket; pack-era rows write 0 tickets.
    if (normalDrawsEarned > 0) {
      if (normalPacksEarned !== 0 || goldenPacksEarned !== 0) {
        throw new Error(
          `[FAIL-FAST] Settlement result ${effectId}/${userId} mixes tickets and packs`,
        );
      }
      log.warn('ticket-era settlement replayed', {
        effectId,
        userId,
        normalDrawsEarned,
        goldenDrawsEarned,
      });
    } else {
      const expectedGoldenPacks = levelUpGoldenPacks(previousLevel, newLevel);
      if (
        goldenDrawsEarned !== 0 ||
        normalPacksEarned !== GAME_NORMAL_PACKS ||
        goldenPacksEarned !== expectedGoldenPacks
      ) {
        throw new Error(
          `[FAIL-FAST] Settlement result ${effectId}/${userId} has inconsistent packs: ` +
            `levels ${previousLevel}->${newLevel}, normal ${normalPacksEarned}/${GAME_NORMAL_PACKS}, ` +
            `golden ${goldenPacksEarned}/${expectedGoldenPacks}, golden draws ${goldenDrawsEarned}`,
        );
      }
    }

    // Reported exactly as the balance applied it (ticket-era rows converted at 0099's rate).
    results.push({
      userId,
      xpEarned,
      newXp,
      newLevel,
      previousLevel,
      normalPacksEarned: requireNonNegativeInteger(
        row.normal_packs_granted,
        'game_settlement_results.normal_packs_granted',
      ),
      goldenPacksEarned: requireNonNegativeInteger(
        row.golden_packs_granted,
        'game_settlement_results.golden_packs_granted',
      ),
    });
  }
  return results;
}

/** Settle one ended-game effect and return the exact committed player results. */
export async function settleGameResults(
  effectId: string,
  effect: WerewolfGameEndedEffect,
  env: SettlementEnv,
): Promise<PlayerSettleResult[]> {
  requireNonEmptyString(effectId, 'effectId');
  requireNonEmptyString(effect.payload.roomCode, 'effect.payload.roomCode');

  const humanParticipants = collectHumanParticipants(effect);
  const { history, participants, roomCode, finishedAt } = effect.payload;
  if (history) {
    if (
      finishedAt === undefined ||
      history.practice !== participants.length < MIN_HUMAN_PLAYERS ||
      participants.length !== history.players.length ||
      participants.some(({ role, userId }, index) => {
        const player = history.players[index];
        return (
          player.userId !== userId || player.role !== role || player.team !== getRoleCamp(role)
        );
      })
    )
      throw new Error('[FAIL-FAST] Inconsistent Werewolf match history');
    return settleMatch(env.DB, {
      gameType: 'werewolf',
      settlementId: effectId,
      roomCode,
      history,
      participantUserIds: participants.map((p) => p.userId),
      finishedAt,
      completedAt: Date.now(),
    });
  }
  if (humanParticipants.length < MIN_HUMAN_PLAYERS) return [];

  const participantsByUserId = new Map(
    humanParticipants.map((participant) => [participant.userId, participant] as const),
  );
  const participantFingerprint = await createParticipantFingerprint(effect);
  const existingResults = await readSettlementResults(
    env.DB,
    effectId,
    effect,
    participantFingerprint,
    participantsByUserId,
  );
  if (existingResults.length > 0) return existingResults;

  const settledAt = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  for (const participant of humanParticipants) {
    statements.push(
      createInsertResultStatement(env.DB, {
        effectId,
        roomCode: effect.payload.roomCode,
        participantFingerprint,
        participant,
        settledAt,
      }),
      createApplyStatsStatement(env.DB, {
        resultsTable: 'game_settlement_results',
        keyColumn: 'effect_id',
        settlementKey: effectId,
        userId: participant.userId,
        gamesPlayedSql: '1',
        trackSettledAt: true,
      }),
      createMarkStatsAppliedStatement(env.DB, {
        resultsTable: 'game_settlement_results',
        keyColumn: 'effect_id',
        settlementKey: effectId,
        userId: participant.userId,
        onlyUnapplied: true,
      }),
    );
  }

  const batchResults = await env.DB.batch(statements);
  for (const result of batchResults) {
    if (!result.success) {
      throw new Error(`[FAIL-FAST] D1 settlement batch failed for effect ${effectId}`);
    }
  }

  return readSettlementResults(
    env.DB,
    effectId,
    effect,
    participantFingerprint,
    participantsByUserId,
  );
}
