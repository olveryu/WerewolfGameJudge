/** Acceptance F1–F4 on the migrated D1: history, statistics, rewards, replay and account merge. */

import {
  DEFAULT_FOREHEAD_CONFIG,
  type ForeheadCompletionPayload,
  type ForeheadEffect,
  foreheadEngine,
  parseForeheadPublicStats,
} from '@game-judge/game-engine/games/forehead/public';
import { env, SELF } from 'cloudflare:test';
import { SignJWT } from 'jose';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { mergeGameCounters } from '../../../features/account/gameStats';
import { getMatchDetail, listMatchHistory } from '../../../features/account/matchHistory';
import { settleGameRewards } from '../../../features/account/settleGameRewards';
import { GAME_ACCOUNT_COUNTERS } from '../../catalog';
import { foreheadUserStats } from '../dbSchema';
import { foreheadEffectSchema, handleForeheadEffect } from '../effects';
import { foreheadStatsSettlement, getForeheadPublicUserStats } from '../publicUserStats';

type Fact = ForeheadCompletionPayload['stats'][number];

const CLEANUP =
  "DELETE FROM rooms WHERE id = 'forehead-room'; DELETE FROM game_match_players; DELETE FROM game_matches; DELETE FROM product_game_reward_results; DELETE FROM product_game_reward_claims; DELETE FROM user_stats; DELETE FROM users;";

beforeEach(async () => {
  await env.DB.exec(CLEANUP);
  await env.DB.prepare(
    `INSERT INTO users (id, display_name, is_anonymous, created_at, updated_at)
     VALUES ('solver', 'Solver', 0, datetime('now'), datetime('now')),
       ('loser', 'Loser', 0, datetime('now'), datetime('now')),
       ('asker', 'Asker', 0, datetime('now'), datetime('now')),
       ('guest', 'Guest', 1, datetime('now'), datetime('now'))`,
  ).run();
});

afterEach(async () => {
  await env.DB.exec(CLEANUP);
});

const zero = {
  gameType: 'forehead',
  gamesPlayed: 0,
  solved: 0,
  wins: 0,
  asks: 0,
  mistakes: 0,
};

const context = {
  bindings: env,
  effectId: 'forehead-effect',
  state: foreheadEngine.createInitialState(DEFAULT_FOREHEAD_CONFIG, {
    roomCode: '4321',
    hostUserId: 'solver',
    nowMs: 1,
    commandId: 'create',
  }),
  roomIdentity: { roomId: 'forehead-room', roomCode: '4321', creationId: 'forehead-creation' },
  createdRevision: 1,
  deliveryAttemptCount: 1,
  dispatchInternal: () => {
    throw new Error('unexpected dispatch');
  },
  publishUserEvent: () => Promise.resolve(),
};

const seats = [
  // Guessed right away without a question: a solver may finish without any penalty.
  { userId: 'solver', role: 'A28', outcome: 'win', asks: 0, mistakes: 0, rank: 1 },
  { userId: 'loser', role: 'A13', outcome: null, asks: 2, mistakes: 1, exited: 1 },
  { userId: 'asker', role: 'A23', outcome: null, asks: 2, mistakes: 0, exited: 1 },
  { userId: 'guest', role: 'A25', outcome: 'loss', asks: 0, mistakes: 2, rank: 2 },
] as const;

/**
 * The effect a finished four-human game writes. The host removed the second and the third seat:
 * one had guessed wrong, the other only ever asked.
 */
function completed(roundId: string, completedAt: number): ForeheadEffect {
  const facts = seats.map((seat): Fact => ({
    userId: seat.userId,
    gamesPlayed: 1,
    solved: seat.outcome === null ? 0 : 1,
    wins: seat.outcome === 'win' ? 1 : 0,
    asks: seat.asks,
    mistakes: seat.mistakes,
  }));
  const stats = facts.filter((fact) => fact.solved === 1 || fact.mistakes > 0);
  return foreheadEffectSchema.parse({
    type: 'forehead.game.completed',
    payload: {
      roundId,
      completedAt,
      completionVersion: 2,
      participantUserIds: stats.map((fact) => fact.userId),
      stats,
      history: {
        practice: false,
        players: seats.map(({ userId, role, outcome, ...details }, seat) => ({
          userId,
          seat,
          role,
          team: null,
          outcome,
          score: null,
          details: { ...details, penalty: details.asks + details.mistakes },
        })),
      },
    },
  });
}

const deliver = (effect: ForeheadEffect) =>
  handleForeheadEffect(effect, { ...context, effectId: effect.payload.roundId });

const account = (userId: string) =>
  env.DB.prepare(
    'SELECT games_played, xp, level, normal_packs, golden_packs FROM user_stats WHERE user_id = ?1',
  )
    .bind(userId)
    .first<{
      games_played: number;
      xp: number;
      level: number;
      normal_packs: number;
      golden_packs: number;
    }>();

describe('Forehead settlement', () => {
  it('writes the whole table into history and counts only registered players who guessed', async () => {
    const completedAt = Date.UTC(2026, 8, 18);
    await deliver(completed('forehead:game:1', completedAt));
    expect(await getForeheadPublicUserStats('solver', env)).toEqual({
      ...zero,
      gamesPlayed: 1,
      solved: 1,
      wins: 1,
    });
    expect(await getForeheadPublicUserStats('loser', env)).toEqual({
      ...zero,
      gamesPlayed: 1,
      asks: 2,
      mistakes: 1,
    });
    for (const userId of ['asker', 'guest']) {
      expect(await getForeheadPublicUserStats(userId, env)).toEqual(zero);
      expect(await account(userId)).toBeNull();
    }
    expect(await account('loser')).toMatchObject({ games_played: 1, xp: 5, normal_packs: 1 });

    const scope = {
      targetId: 'solver',
      viewerId: 'solver',
      gameType: 'forehead',
      now: Date.now(),
    } as const;
    const { items } = await listMatchHistory(env.DB, scope);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ role: 'A28', outcome: 'win', score: null, practice: false });
    const detail = await getMatchDetail(env.DB, scope, Number(items[0].matchId));
    expect(detail?.players.map((player) => [player.role, player.outcome])).toEqual([
      ['A28', 'win'],
      ['A13', null],
      ['A23', null],
      ['A25', 'loss'],
    ]);
    expect(detail?.players[0]?.details).toEqual({ asks: 0, mistakes: 0, rank: 1, penalty: 0 });
    expect(detail?.players[2]?.details).toEqual({ asks: 2, mistakes: 0, exited: 1, penalty: 2 });
    // A guest's seat stays anonymous and never links back, also after they register.
    await env.DB.prepare("UPDATE users SET is_anonymous = 0 WHERE id = 'guest'").run();
    await deliver(completed('forehead:game:1', completedAt));
    expect(await getForeheadPublicUserStats('guest', env)).toEqual(zero);
    expect((await listMatchHistory(env.DB, { ...scope, targetId: 'guest' })).items).toEqual([]);
  });

  it('settles one game once, refuses changed facts under the same key and counts the next game', async () => {
    const effect = completed('forehead:game:1', 1);
    await deliver(effect);
    const settled = await account('solver');
    await deliver(effect);
    expect(await account('solver')).toEqual(settled);
    await expect(
      deliver({
        ...effect,
        payload: {
          ...effect.payload,
          stats: effect.payload.stats.map((fact) => ({ ...fact, asks: fact.asks + 1 })),
        },
      }),
    ).rejects.toThrow();
    expect(await account('solver')).toEqual(settled);
    await deliver(completed('forehead:game:2', 2));
    expect((await getForeheadPublicUserStats('solver', env)).gamesPlayed).toBe(2);
  });

  it('adds the golden pack at the fifth game of a UTC+8 day only', async () => {
    const midnight = Date.UTC(2026, 8, 18, 16); // 00:00 of 19 September in UTC+8
    const packs: number[] = [];
    for (let game = 1; game <= 6; game += 1) {
      await deliver(completed(`forehead:game:${game}`, midnight - 10 + game));
      packs.push((await account('loser'))!.golden_packs);
    }
    const daily = packs[4] - packs[3];
    expect(daily).toBe(1);
    expect(packs[5]).toBe(packs[4]);
    // A new day starts a new count, so its first four games add none.
    const before = (await account('loser'))!;
    for (let game = 7; game <= 10; game += 1) {
      await deliver(completed(`forehead:game:${game}`, midnight + game));
    }
    const after = (await account('loser'))!;
    expect(after.golden_packs - before.golden_packs).toBe(after.level - before.level);
    expect(after.normal_packs).toBe(before.normal_packs + 4);
  });
});

describe('Forehead cumulative statistics', () => {
  it('returns the exact round status with stats before and after the settlement is applied', async () => {
    const { roomId, roomCode, creationId } = context.roomIdentity;
    await env.DB.prepare(
      `INSERT INTO rooms (id, code, game_type, host_user_id, creation_id, config_json, status, created_at, updated_at)
       VALUES (?, ?, 'forehead', 'solver', ?, '{}', 'active', datetime('now'), datetime('now'))`,
    )
      .bind(roomId, roomCode, creationId)
      .run();
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ sub: 'solver', ver: 0, iat: now, exp: now + 3600 })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode(env.JWT_SECRET));
    const read = (roundId: string, userId = 'solver') =>
      SELF.fetch(
        `https://test.local/api/games/forehead/users/${userId}/stats?${new URLSearchParams({ roomId, roundId })}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );

    const roundId = 'forehead:game:1';
    expect(await (await read(roundId)).json()).toEqual({ stats: zero, settlement: 'pending' });
    await deliver(completed(roundId, 1));
    const actual = { ...zero, gamesPlayed: 1, solved: 1, wins: 1 };
    expect(await (await read(roundId)).json()).toEqual({ stats: actual, settlement: 'settled' });
    expect(await (await read('forehead:game:2')).json()).toEqual({
      stats: actual,
      settlement: 'pending',
    });
    expect((await read(roundId, 'loser')).status).toBe(403);
  });

  it('serves the strict game DTO through the existing authenticated stats route', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ sub: 'solver', ver: 0, iat: now, exp: now + 3600 })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode(env.JWT_SECRET));
    const response = await SELF.fetch('https://test.local/api/games/forehead/users/solver/stats', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    expect(parseForeheadPublicStats(await response.json())).toEqual(zero);
  });

  it('adds one row to the reward writes, reads by primary key and goes with the account', async () => {
    const input = (settlementId: string, participantUserIds: string[]) => ({
      settlementId,
      gameType: 'forehead' as const,
      kind: 'completion' as const,
      completedAt: 1,
      participantUserIds,
    });
    const baseline = createRowCountingDb(env.DB);
    await settleGameRewards(baseline.db, input('baseline', ['asker']));
    const counted = createRowCountingDb(env.DB);
    await settleGameRewards(
      counted.db,
      input('counted', ['loser']),
      foreheadStatsSettlement([
        { userId: 'loser', gamesPlayed: 1, solved: 0, wins: 0, asks: 0, mistakes: 1 },
      ]),
    );
    expect(counted.counts.rowsWritten).toBeLessThanOrEqual(baseline.counts.rowsWritten + 2);

    await env.DB.batch(
      Array.from({ length: 256 }, (_, index) =>
        env.DB.prepare(
          `INSERT INTO users (id, display_name, is_anonymous, created_at, updated_at)
           VALUES (?1, 'Other', 0, datetime('now'), datetime('now'))`,
        ).bind(`other-${index}`),
      ),
    );
    await env.DB.prepare(
      `INSERT INTO forehead_user_stats (user_id, games_played, solved, wins, asks, mistakes)
       SELECT id, 9, 1, 1, 1, 1 FROM users WHERE id LIKE 'other-%'`,
    ).run();
    counted.reset();
    expect(
      (await getForeheadPublicUserStats('loser', { ...env, DB: counted.db })).gamesPlayed,
    ).toBe(1);
    expect(counted.counts.rowsRead).toBeLessThanOrEqual(2);

    await env.DB.prepare("DELETE FROM users WHERE id = 'loser'").run();
    expect(
      await env.DB.prepare(
        "SELECT user_id FROM forehead_user_stats WHERE user_id = 'loser'",
      ).first(),
    ).toBeNull();
  });

  it.each([
    'games_played = -1',
    'games_played = 0',
    'solved = 3',
    'wins = 2',
    'asks = -1',
    'mistakes = 0.5',
  ])('refuses %s in the database', async (assignment) => {
    await env.DB.prepare(
      `INSERT INTO forehead_user_stats (user_id, games_played, solved, wins, asks, mistakes)
       VALUES ('solver', 2, 1, 1, 4, 2)`,
    ).run();
    await expect(
      env.DB.prepare(`UPDATE forehead_user_stats SET ${assignment} WHERE user_id = 'solver'`).run(),
    ).rejects.toThrow();
  });

  it('rolls back reward and stats together when the stats write fails', async () => {
    const input = {
      settlementId: 'failed-round',
      gameType: 'forehead' as const,
      kind: 'completion' as const,
      completedAt: 1,
      participantUserIds: ['solver'],
    };
    const stats = foreheadStatsSettlement([
      { userId: 'solver', gamesPlayed: 1, solved: 1, wins: 1, asks: 0, mistakes: 0 },
    ]);
    await expect(
      settleGameRewards(env.DB, input, {
        ...stats,
        createStatement: (db) =>
          db.prepare(
            `INSERT INTO forehead_user_stats (user_id, games_played, solved, wins, asks, mistakes)
             VALUES ('solver', 1, 0, 1, 0, 0)`,
          ),
      }),
    ).rejects.toThrow();
    expect(await account('solver')).toBeNull();
    expect(await getForeheadPublicUserStats('solver', env)).toEqual(zero);
    await settleGameRewards(env.DB, input, stats);
    expect((await getForeheadPublicUserStats('solver', env)).wins).toBe(1);
  });

  it('adds both accounts’ totals when they merge', async () => {
    expect(GAME_ACCOUNT_COUNTERS).toContain(foreheadUserStats);
    await env.DB.prepare(
      `INSERT INTO forehead_user_stats (user_id, games_played, solved, wins, asks, mistakes)
       VALUES ('loser', 3, 2, 1, 7, 4), ('solver', 5, 4, 4, 1, 2)`,
    ).run();
    await mergeGameCounters(env.DB, foreheadUserStats, 'loser', 'solver').run();
    expect(await getForeheadPublicUserStats('solver', env)).toEqual({
      gameType: 'forehead',
      gamesPlayed: 8,
      solved: 6,
      wins: 5,
      asks: 8,
      mistakes: 6,
    });
  });
});
