/** Game settlement ledger, deterministic rewards, and outbox retry contracts. */

import type {
  WerewolfGameEndedEffect,
  WerewolfInternalCommand,
} from '@game-judge/game-engine/games/werewolf/public';
import type { RoleId } from '@game-judge/game-engine/games/werewolf/public';
import type { GameState } from '@game-judge/game-engine/games/werewolf/public';
import { werewolfEngine } from '@game-judge/game-engine/games/werewolf/public';
import type { RoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { getLevel } from '@game-judge/game-engine/product/growth';
import { GAME_NORMAL_PACKS, LEVEL_UP_GOLDEN_PACKS } from '@game-judge/game-engine/product/rewards';
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { createRowCountingDb } from '../../../../../test/rowCountingDb';
import type { WorkerEffectContext } from '../../../../platform/gameModules/workerModule';
import { handleWerewolfEffect, werewolfEffectSchema } from '../../effects';
import { settleGameResults } from '../settleGameResults';

/**
 * Measured on local D1 (16 rows for two registered humans): the result insert with its index
 * entries, the user_stats upsert and the stats_applied update. Camp statistics read the result
 * rows; nothing is copied for them.
 */
const SETTLEMENT_ROWS_WRITTEN_PER_PLAYER = 8;

const ROLES: readonly RoleId[] = ['wolf', 'seer', 'villager', 'villager', 'villager', 'villager'];

/** Human participants only — the engine never lists bot seats in the ended effect. */
function buildEndedEffect(roomCode: string, humanCount = ROLES.length): WerewolfGameEndedEffect {
  return {
    type: 'werewolf.game.ended',
    payload: {
      roomCode,
      participants: Array.from({ length: humanCount }, (_, seat) => {
        const role = ROLES[seat];
        if (role === undefined) {
          throw new Error(`Missing settlement test role for seat ${seat}`);
        }
        return { userId: `user-${seat}`, role };
      }),
    },
  };
}

async function insertUser(userId: string, isAnonymous: boolean): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO users (id, display_name, is_anonymous, created_at, updated_at)
     VALUES (?1, ?2, ?3, datetime('now'), datetime('now'))`,
  )
    .bind(userId, userId, isAnonymous ? 1 : 0)
    .run();
}

async function insertEffectUsers(registeredUserIds: readonly string[]): Promise<void> {
  const registered = new Set(registeredUserIds);
  for (let seat = 0; seat < ROLES.length; seat += 1) {
    const userId = `user-${seat}`;
    await insertUser(userId, !registered.has(userId));
  }
}

async function readStats(userId: string): Promise<{
  xp: number;
  level: number;
  games_played: number;
  normal_packs: number;
  golden_packs: number;
}> {
  const row = await env.DB.prepare(
    `SELECT xp, level, games_played, normal_packs, golden_packs
     FROM user_stats
     WHERE user_id = ?1`,
  )
    .bind(userId)
    .first<{
      xp: number;
      level: number;
      games_played: number;
      normal_packs: number;
      golden_packs: number;
    }>();
  if (row === null) throw new Error(`Missing stats for ${userId}`);
  return row;
}

function buildSnapshot(): ReturnType<typeof createRoomSnapshot<GameState>> {
  const state = werewolfEngine.createInitialState(
    { templateRoles: ROLES },
    {
      roomCode: 'EFFECT-ROOM',
      hostUserId: 'user-0',
      nowMs: 1,
      commandId: 'create-settlement-test',
    },
  );
  return createRoomSnapshot(state, 1);
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM game_settlement_results').run();
  await env.DB.prepare('DELETE FROM user_stats').run();
  await env.DB.prepare('DELETE FROM room_participants').run();
  await env.DB.prepare('DELETE FROM rooms').run();
  await env.DB.prepare('DELETE FROM users').run();
});

describe('settleGameResults', () => {
  it('atomically settles every registered human and records exact outcomes', async () => {
    const effect = buildEndedEffect('SETTLE-SUCCESS');
    await insertEffectUsers(['user-0', 'user-1']);

    const results = await settleGameResults('effect-success', effect, env);

    expect(results).toHaveLength(2);
    for (const result of results) {
      expect(result.normalPacksEarned).toBe(1);
      expect(result.goldenPacksEarned).toBe(result.newLevel > result.previousLevel ? 1 : 0);
      const stats = await readStats(result.userId);
      expect(stats).toEqual({
        xp: result.newXp,
        level: result.newLevel,
        games_played: 1,
        normal_packs: result.normalPacksEarned,
        golden_packs: result.goldenPacksEarned,
      });
    }
    const rows = await env.DB.prepare(
      `SELECT effect_id, stats_applied
       FROM game_settlement_results
       ORDER BY user_id`,
    ).all<{ effect_id: string; stats_applied: number }>();
    expect(rows.results).toEqual([
      { effect_id: 'effect-success', stats_applied: 1 },
      { effect_id: 'effect-success', stats_applied: 1 },
    ]);
  });

  it('continues leveling from a persisted Lv.51 account', async () => {
    const effect = buildEndedEffect('SETTLE-ABOVE-51');
    await insertEffectUsers(['user-0']);
    await env.DB.prepare(
      `INSERT INTO user_stats (user_id, xp, level, updated_at)
       VALUES (?1, 4439, 51, datetime('now'))`,
    )
      .bind('user-0')
      .run();

    const [result] = await settleGameResults('effect-above-51', effect, env);
    if (result === undefined) throw new Error('Missing settlement result above Lv.51');

    expect(result.previousLevel).toBe(51);
    expect(result.newLevel).toBe(getLevel(result.newXp));
    expect(result.newLevel).toBeGreaterThanOrEqual(52);
    expect(result.goldenPacksEarned).toBe(1);
    expect((await readStats('user-0')).level).toBe(result.newLevel);
  });

  it('grants one level-up pack per level', async () => {
    const effect = buildEndedEffect('SETTLE-MULTILEVEL');
    await insertEffectUsers(['user-0']);
    await env.DB.prepare(
      `INSERT INTO user_stats (user_id, xp, level, updated_at)
       VALUES (?1, 59, 0, datetime('now'))`,
    )
      .bind('user-0')
      .run();

    const [committed] = await settleGameResults('effect-multilevel-0', effect, env);
    if (committed === undefined) throw new Error('Missing multi-level settlement result');

    expect(committed.newLevel - committed.previousLevel).toBe(2);
    expect(committed.goldenPacksEarned).toBe(2 * LEVEL_UP_GOLDEN_PACKS);
    expect((await readStats('user-0')).golden_packs).toBe(2 * LEVEL_UP_GOLDEN_PACKS);
    expect(await settleGameResults('effect-multilevel-0', effect, env)).toEqual([committed]);
  });

  it('fails fast when a replayed multi-level result recorded one level-up pack', async () => {
    const effect = buildEndedEffect('SETTLE-MULTILEVEL');
    await insertEffectUsers(['user-0']);
    await env.DB.prepare(
      `INSERT INTO user_stats (user_id, xp, level, updated_at)
       VALUES (?1, 59, 0, datetime('now'))`,
    )
      .bind('user-0')
      .run();
    const [committed] = await settleGameResults('effect-multilevel-0', effect, env);
    if (committed === undefined) throw new Error('Missing multi-level settlement result');
    expect(committed.newLevel - committed.previousLevel).toBe(2);

    await env.DB.prepare(
      `UPDATE game_settlement_results
       SET golden_packs_earned = ?3
       WHERE effect_id = ?1 AND user_id = ?2`,
    )
      .bind('effect-multilevel-0', 'user-0', LEVEL_UP_GOLDEN_PACKS)
      .run();

    await expect(settleGameResults('effect-multilevel-0', effect, env)).rejects.toThrow(
      `[FAIL-FAST] Settlement result effect-multilevel-0/user-0 has inconsistent packs: ` +
        `levels 0->2, normal ${GAME_NORMAL_PACKS}/${GAME_NORMAL_PACKS}, ` +
        `golden ${LEVEL_UP_GOLDEN_PACKS}/${2 * LEVEL_UP_GOLDEN_PACKS}, golden draws 0`,
    );
  });

  it('does not settle a game with fewer than six distinct human players', async () => {
    const effect = buildEndedEffect('SETTLE-SHORT', 5);
    await insertUser('user-0', false);

    await expect(settleGameResults('effect-short', effect, env)).resolves.toEqual([]);

    const stats = await env.DB.prepare('SELECT user_id FROM user_stats').all();
    const results = await env.DB.prepare('SELECT effect_id FROM game_settlement_results').all();
    expect(stats.results).toHaveLength(0);
    expect(results.results).toHaveLength(0);
  });

  it('counts anonymous humans toward eligibility but rewards registered users only', async () => {
    const effect = buildEndedEffect('SETTLE-MIXED');
    await insertEffectUsers(['user-0']);

    const results = await settleGameResults('effect-mixed', effect, env);

    expect(results).toHaveLength(1);
    expect(results[0]?.userId).toBe('user-0');
    expect((await readStats('user-0')).games_played).toBe(1);
  });

  it('a six-seat room with one bot has five humans and misses the threshold', async () => {
    const effect = buildEndedEffect('SETTLE-BOTS', 5);
    await insertEffectUsers(['user-0']);

    await expect(settleGameResults('effect-bots', effect, env)).resolves.toEqual([]);
  });

  it('writes one result row per registered human and no copy for camp statistics', async () => {
    const effect = buildEndedEffect('SETTLE-WRITE-BUDGET');
    await insertEffectUsers(['user-0', 'user-1']);
    const measured = createRowCountingDb(env.DB);

    const results = await settleGameResults('effect-write-budget', effect, {
      ...env,
      DB: measured.db,
    });

    expect(results).toHaveLength(2);
    expect(measured.counts.rowsWritten).toBe(SETTLEMENT_ROWS_WRITTEN_PER_PLAYER * results.length);
  });

  it('stores settled_at in toISOString form, which public statistics compare as strings', async () => {
    const effect = buildEndedEffect('SETTLE-ISO');
    await insertEffectUsers(['user-0']);
    await settleGameResults('effect-iso', effect, env);

    const row = await env.DB.prepare(
      'SELECT settled_at FROM game_settlement_results WHERE effect_id = ?1',
    )
      .bind('effect-iso')
      .first<{ settled_at: string }>();
    if (row === null) throw new Error('Missing ISO settlement row');
    expect(new Date(row.settled_at).toISOString()).toBe(row.settled_at);
  });

  it('returns the exact committed results on replay without awarding twice', async () => {
    const effect = buildEndedEffect('SETTLE-REPLAY');
    await insertEffectUsers(['user-0']);

    const firstResults = await settleGameResults('effect-replay', effect, env);
    const replayResults = await settleGameResults('effect-replay', effect, env);

    expect(replayResults).toEqual(firstResults);
    expect((await readStats('user-0')).games_played).toBe(1);
    const settlements = await env.DB.prepare(
      `SELECT effect_id
       FROM game_settlement_results
       WHERE user_id = ?1`,
    )
      .bind('user-0')
      .all<{ effect_id: string }>();
    expect(settlements.results).toEqual([{ effect_id: 'effect-replay' }]);
  });

  it('replays a historical result committed under the Lv.51 cap', async () => {
    const effect = buildEndedEffect('SETTLE-LEGACY-CAP');
    await insertEffectUsers(['user-0']);
    await env.DB.prepare(
      `INSERT INTO user_stats (user_id, xp, level, updated_at)
       VALUES (?1, 4439, 51, datetime('now'))`,
    )
      .bind('user-0')
      .run();
    const [committed] = await settleGameResults('effect-legacy-cap', effect, env);
    if (committed === undefined) throw new Error('Missing legacy-cap settlement result');
    expect(committed.newLevel).toBeGreaterThanOrEqual(52);

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE game_settlement_results
           SET new_level = 51, golden_packs_earned = 0
           WHERE effect_id = ?1 AND user_id = ?2`,
      ).bind('effect-legacy-cap', 'user-0'),
      env.DB.prepare(
        `UPDATE user_stats
           SET level = 51, golden_packs = 0
           WHERE user_id = ?1`,
      ).bind('user-0'),
    ]);

    const replayed = await settleGameResults('effect-legacy-cap', effect, env);

    expect(replayed).toEqual([
      {
        ...committed,
        newLevel: 51,
        goldenPacksEarned: 0,
      },
    ]);
    expect((await readStats('user-0')).games_played).toBe(1);
  });

  it('reproduces rewards from effectId and userId after rebuilding persistence', async () => {
    const effect = buildEndedEffect('SETTLE-DETERMINISTIC');
    await insertEffectUsers(['user-0']);
    const firstResults = await settleGameResults('effect-deterministic', effect, env);

    await env.DB.prepare('DELETE FROM game_settlement_results').run();
    await env.DB.prepare('DELETE FROM user_stats').run();
    const rebuiltResults = await settleGameResults('effect-deterministic', effect, env);

    expect(rebuiltResults).toEqual(firstResults);
  });

  it('replays a ticket-era result row as the packs its tickets converted to', async () => {
    const effect = buildEndedEffect('SETTLE-TICKET-ERA');
    await insertEffectUsers(['user-0']);
    const [committed] = await settleGameResults('effect-ticket-era', effect, env);
    if (committed === undefined) throw new Error('Missing ticket-era settlement result');
    await env.DB.prepare(
      `UPDATE game_settlement_results
       SET normal_draws_earned = 6, golden_draws_earned = 1,
           normal_packs_earned = 0, golden_packs_earned = 0
       WHERE effect_id = ?1`,
    )
      .bind('effect-ticket-era')
      .run();

    // (6 + 4) / 5 = 2 normal, (1 + 4) / 5 = 1 golden: the rate 0099 applies to balances.
    expect(await settleGameResults('effect-ticket-era', effect, env)).toEqual([
      { ...committed, normalPacksEarned: 2, goldenPacksEarned: 1 },
    ]);
  });

  it('fails fast on a result row that holds both tickets and packs', async () => {
    const effect = buildEndedEffect('SETTLE-MIXED');
    await insertEffectUsers(['user-0']);
    await settleGameResults('effect-mixed', effect, env);
    await env.DB.prepare(
      'UPDATE game_settlement_results SET normal_draws_earned = 3 WHERE effect_id = ?1',
    )
      .bind('effect-mixed')
      .run();

    await expect(settleGameResults('effect-mixed', effect, env)).rejects.toThrow(
      'mixes tickets and packs',
    );
  });

  it('fails fast instead of replaying a malformed persisted result', async () => {
    const effect = buildEndedEffect('SETTLE-MALFORMED');
    await insertEffectUsers(['user-0']);
    await settleGameResults('effect-malformed', effect, env);
    await env.DB.prepare(
      `UPDATE game_settlement_results
       SET participant_fingerprint = 'corrupt'
       WHERE effect_id = ?1`,
    )
      .bind('effect-malformed')
      .run();

    await expect(settleGameResults('effect-malformed', effect, env)).rejects.toThrow(
      'does not match its game effect',
    );
  });

  it('serializes concurrent effects against the stats row each one observed', async () => {
    const effect = buildEndedEffect('SETTLE-CONCURRENT');
    await insertEffectUsers(['user-0']);

    const [[left], [right]] = await Promise.all([
      settleGameResults('effect-concurrent-left', effect, env),
      settleGameResults('effect-concurrent-right', effect, env),
    ]);
    if (left === undefined || right === undefined) {
      throw new Error('Concurrent settlement did not return both registered-player results');
    }

    const ordered = [left, right].sort((a, b) => a.newXp - b.newXp);
    expect(ordered[0]?.previousLevel).toBe(0);
    expect(ordered[1]?.newXp).toBe((await readStats('user-0')).xp);
    expect((await readStats('user-0')).games_played).toBe(2);
    const ledgerRows = await env.DB.prepare(
      `SELECT previous_xp, new_xp
       FROM game_settlement_results
       WHERE user_id = ?1
       ORDER BY previous_xp`,
    )
      .bind('user-0')
      .all<{ previous_xp: number; new_xp: number }>();
    expect(ledgerRows.results[1]?.previous_xp).toBe(ledgerRows.results[0]?.new_xp);
  });

  it('fails fast when the effect repeats a participant identity', async () => {
    const effect = buildEndedEffect('SETTLE-DUPLICATE');
    const firstParticipant = effect.payload.participants[0];
    if (firstParticipant === undefined) throw new Error('Missing test participant');
    const malformed: WerewolfGameEndedEffect = {
      ...effect,
      payload: {
        ...effect.payload,
        participants: [...effect.payload.participants, firstParticipant],
      },
    };

    await expect(settleGameResults('effect-duplicate', malformed, env)).rejects.toThrow(
      'duplicate participant',
    );
  });
});

describe('Werewolf game-ended effect handler', () => {
  it('rejects malformed effects before settlement', () => {
    expect(() =>
      werewolfEffectSchema.parse({
        type: 'werewolf.game.ended',
        payload: {
          roomCode: 'SCHEMA',
          participants: [{ userId: 'user-0' }],
        },
      }),
    ).toThrow();
  });

  it('retries exact D1 results until the internal command commits successfully', async () => {
    const effect = buildEndedEffect('EFFECT-ROOM');
    await insertEffectUsers(['user-0']);
    const dispatchCalls: { commandId: string; command: WerewolfInternalCommand }[] = [];
    const publishedEvents: { userId: string; eventId: string; message: object }[] = [];
    let dispatchOutcome: 'transportRejected' | 'domainRejected' | 'success' = 'transportRejected';
    const snapshot = buildSnapshot();

    const context: WorkerEffectContext<GameState, WerewolfInternalCommand> = {
      bindings: env,
      effectId: 'effect-handler-retry',
      state: snapshot.state,
      roomIdentity: {
        roomId: 'effect-room-id',
        roomCode: 'EFFECT-ROOM',
        creationId: 'effect-room-creation',
      },
      createdRevision: 12,
      deliveryAttemptCount: 1,
      dispatchInternal: async (commandId, command): Promise<RoomCommandResult<GameState>> => {
        dispatchCalls.push({ commandId, command });
        if (dispatchOutcome === 'transportRejected') {
          return { kind: 'rejected', commandId, reason: 'temporary_rejection' };
        }
        if (dispatchOutcome === 'domainRejected') {
          return {
            kind: 'committed',
            commandId,
            snapshot,
            outcome: { kind: 'domainRejected', reason: 'roster_rejected' },
          };
        }
        return {
          kind: 'committed',
          commandId,
          snapshot,
          outcome: { kind: 'success' },
        };
      },
      publishUserEvent: async (userId, eventId, message) => {
        publishedEvents.push({ userId, eventId, message });
      },
    };

    await expect(handleWerewolfEffect(effect, context)).rejects.toThrow('was rejected');
    expect(publishedEvents).toEqual([]);
    expect((await readStats('user-0')).games_played).toBe(1);

    dispatchOutcome = 'domainRejected';
    await expect(handleWerewolfEffect(effect, context)).rejects.toThrow('failed');
    expect(publishedEvents).toEqual([]);
    expect((await readStats('user-0')).games_played).toBe(1);

    dispatchOutcome = 'success';
    await handleWerewolfEffect(effect, context);

    expect((await readStats('user-0')).games_played).toBe(1);
    expect(dispatchCalls).toHaveLength(3);
    expect(new Set(dispatchCalls.map((call) => call.commandId)).size).toBe(1);
    const firstDispatch = dispatchCalls[0];
    if (firstDispatch === undefined) throw new Error('Missing internal dispatch');
    if (firstDispatch.command.type !== 'werewolf.growth.applyRosterLevels') {
      throw new Error(`Unexpected internal command ${firstDispatch.command.type}`);
    }
    expect(typeof firstDispatch.command.levels['user-0']).toBe('number');
    for (const call of dispatchCalls) {
      expect(call.command).toEqual(firstDispatch.command);
    }

    expect(publishedEvents).toHaveLength(1);
    const publishedEvent = publishedEvents[0];
    if (publishedEvent === undefined) throw new Error('Missing settlement event');
    expect(publishedEvent.userId).toBe('user-0');
    expect(publishedEvent.eventId).toBe('effect-handler-retry:user-0');
    expect(publishedEvent.message).toMatchObject({
      type: 'SETTLE_RESULT',
      eventId: 'effect-handler-retry:user-0',
      gameType: 'werewolf',
      settlementId: 'effect-handler-retry',
      endedRevision: 12,
    });
  });
});
