import {
  drawbluffEngine,
  parseDrawbluffPublicStats,
} from '@game-judge/game-engine/games/drawbluff/public';
import { env, SELF } from 'cloudflare:test';
import { SignJWT } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { settleGameRewards } from '../../../features/account/settleGameRewards';
import { drawbluffEffectSchema, handleDrawbluffEffect } from '../effects';
import { drawbluffStatsSettlement, getDrawbluffPublicUserStats } from '../publicUserStats';

const counts = {
  correctGuesses: 2,
  votesCast: 3,
  fooledPlayers: 1,
  drawingGuesses: 2,
  flowersReceived: 1,
  eggsReceived: 2,
  tomatoesReceived: 3,
};
const emptyCounts = {
  correctGuesses: 0,
  votesCast: 0,
  fooledPlayers: 0,
  drawingGuesses: 0,
  flowersReceived: 0,
  eggsReceived: 0,
  tomatoesReceived: 0,
};

beforeEach(async () => {
  await env.DB.exec(
    'DELETE FROM product_game_reward_results; DELETE FROM product_game_reward_claims; DELETE FROM user_stats; DELETE FROM users;',
  );
  await env.DB.prepare(
    `INSERT INTO users (id, display_name, is_anonymous, created_at, updated_at)
     VALUES ('stats-user', 'Player', 0, datetime('now'), datetime('now')),
       ('stats-guest', 'Guest', 1, datetime('now'), datetime('now'))`,
  ).run();
});

describe('Drawbluff cumulative statistics', () => {
  it('delivers legacy and current owner effects without synthesizing legacy stats', async () => {
    const context = {
      bindings: env,
      effectId: 'stats-effect',
      state: drawbluffEngine.createInitialState(
        {
          numberOfPlayers: 4,
          rounds: 1,
          drawingLimitSeconds: null,
          writingLimitSeconds: null,
          votingLimitSeconds: null,
          includesAdultWords: false,
        },
        { roomCode: '4321', hostUserId: 'stats-user', nowMs: 1, commandId: 'create' },
      ),
      roomIdentity: { roomId: 'stats-room', roomCode: '4321', creationId: 'stats-creation' },
      createdRevision: 1,
      deliveryAttemptCount: 1,
      dispatchInternal: () => {
        throw new Error('unexpected dispatch');
      },
      publishUserEvent: () => Promise.resolve(),
    };
    const payload = {
      roundId: 'legacy',
      completedAt: 1,
      participantUserIds: ['stats-user', 'stats-guest'],
    };
    await handleDrawbluffEffect(
      drawbluffEffectSchema.parse({
        type: 'drawbluff.game.completed',
        payload,
      }),
      context,
    );
    expect((await getDrawbluffPublicUserStats('stats-user', env)).gamesPlayed).toBe(0);
    const current = drawbluffEffectSchema.parse({
      type: 'drawbluff.game.completed',
      payload: {
        ...payload,
        roundId: 'current',
        completionVersion: 2,
        stats: payload.participantUserIds.map((userId) => ({ userId, gamesPlayed: 1, ...counts })),
      },
    });
    await handleDrawbluffEffect(current, context);
    await handleDrawbluffEffect(current, context);
    expect((await getDrawbluffPublicUserStats('stats-user', env)).gamesPlayed).toBe(1);
    expect(
      await env.DB.prepare(
        "SELECT games_played FROM user_stats WHERE user_id = 'stats-user'",
      ).first(),
    ).toEqual({ games_played: 2 });
  });

  it('serves the strict game DTO through the existing authenticated stats route', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ sub: 'stats-user', ver: 0, iat: now, exp: now + 3600 })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode(env.JWT_SECRET));
    const response = await SELF.fetch(
      'https://test.local/api/games/drawbluff/users/stats-user/stats',
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(response.status).toBe(200);
    expect(parseDrawbluffPublicStats(await response.json())).toEqual({
      gameType: 'drawbluff',
      gamesPlayed: 0,
      ...emptyCounts,
    });
  });

  it('atomically counts only registered recipients, replays once, and deletes with the account', async () => {
    const counted = createRowCountingDb(env.DB);
    const input = {
      settlementId: 'stats-round',
      gameType: 'drawbluff' as const,
      kind: 'completion' as const,
      completedAt: 1,
      participantUserIds: ['stats-user', 'stats-guest'],
    };
    const stats = drawbluffStatsSettlement(
      input.participantUserIds.map((userId) => ({ userId, gamesPlayed: 1 as const, ...counts })),
    );
    await env.DB.prepare(
      `INSERT INTO users (id, display_name, is_anonymous, created_at, updated_at)
       VALUES ('baseline-user', 'Baseline', 0, datetime('now'), datetime('now'))`,
    ).run();
    const baseline = createRowCountingDb(env.DB);
    await settleGameRewards(baseline.db, {
      ...input,
      settlementId: 'baseline-round',
      participantUserIds: ['baseline-user', 'stats-guest'],
    });
    expect(baseline.counts.rowsWritten).toBeLessThanOrEqual(11);
    const first = await settleGameRewards(counted.db, input, stats);
    const initialWrites = counted.counts.rowsWritten;
    expect(initialWrites).toBeGreaterThan(0);
    // One registered counter adds its row and primary-key index to the same reward baseline.
    expect(initialWrites).toBeLessThanOrEqual(baseline.counts.rowsWritten + 2);
    expect(await settleGameRewards(env.DB, input, stats)).toEqual(first);
    expect(await getDrawbluffPublicUserStats('stats-user', env)).toEqual({
      gameType: 'drawbluff',
      gamesPlayed: 1,
      ...counts,
    });
    expect(await getDrawbluffPublicUserStats('stats-guest', env)).toEqual({
      gameType: 'drawbluff',
      gamesPlayed: 0,
      ...emptyCounts,
    });
    await env.DB.prepare("UPDATE users SET is_anonymous = 0 WHERE id = 'stats-guest'").run();
    await settleGameRewards(env.DB, input, stats);
    expect((await getDrawbluffPublicUserStats('stats-guest', env)).gamesPlayed).toBe(0);
    counted.reset();
    expect(
      (await getDrawbluffPublicUserStats('stats-user', { ...env, DB: counted.db })).gamesPlayed,
    ).toBe(1);
    expect(counted.counts.rowsRead).toBeLessThanOrEqual(2);
    await expect(
      env.DB.prepare(
        "UPDATE drawbluff_user_stats SET games_played = -1 WHERE user_id = 'stats-user'",
      ).run(),
    ).rejects.toThrow();
    await expect(
      env.DB.prepare(
        "UPDATE drawbluff_user_stats SET games_played = 0.5 WHERE user_id = 'stats-user'",
      ).run(),
    ).rejects.toThrow();
    await env.DB.prepare("DELETE FROM users WHERE id = 'stats-user'").run();
    expect(
      await env.DB.prepare(
        "SELECT * FROM drawbluff_user_stats WHERE user_id = 'stats-user'",
      ).first(),
    ).toBeNull();
  });

  it('rolls back reward and stats together when the stats write fails', async () => {
    const input = {
      settlementId: 'failed-round',
      gameType: 'drawbluff' as const,
      kind: 'completion' as const,
      completedAt: 1,
      participantUserIds: ['stats-user'],
    };
    const stats = drawbluffStatsSettlement([{ userId: 'stats-user', gamesPlayed: 1, ...counts }]);
    await expect(
      settleGameRewards(env.DB, input, {
        ...stats,
        createStatement: (db) =>
          db.prepare(
            "INSERT INTO drawbluff_user_stats (user_id, games_played) VALUES ('stats-user', -1)",
          ),
      }),
    ).rejects.toThrow();
    expect(
      await env.DB.prepare("SELECT * FROM user_stats WHERE user_id = 'stats-user'").first(),
    ).toBeNull();
    expect(
      await env.DB.prepare(
        "SELECT * FROM product_game_reward_claims WHERE id = 'failed-round'",
      ).first(),
    ).toBeNull();
    expect((await getDrawbluffPublicUserStats('stats-user', env)).gamesPlayed).toBe(0);
    await settleGameRewards(env.DB, input, stats);
    expect((await getDrawbluffPublicUserStats('stats-user', env)).gamesPlayed).toBe(1);
  });

  it.each([8, 256])('keeps primary-key reads bounded with %i unrelated accounts', async (size) => {
    await env.DB.batch(
      Array.from({ length: size }, (_, index) =>
        env.DB.prepare(
          `INSERT INTO users (id, display_name, is_anonymous, created_at, updated_at)
         VALUES (?1, 'Other', 0, datetime('now'), datetime('now'))`,
        ).bind(`other-${index}`),
      ),
    );
    await env.DB.batch(
      Array.from({ length: size }, (_, index) =>
        env.DB.prepare(
          `INSERT INTO drawbluff_user_stats
            (user_id, games_played, correct_guesses, votes_cast, fooled_players, drawing_guesses,
             flowers_received, eggs_received, tomatoes_received)
           VALUES (?1, 1000, 0, 0, 0, 0, 0, 0, 0)`,
        ).bind(`other-${index}`),
      ),
    );
    const measured = createRowCountingDb(env.DB);
    expect(
      (await getDrawbluffPublicUserStats('stats-user', { ...env, DB: measured.db })).gamesPlayed,
    ).toBe(0);
    expect(measured.counts.rowsRead).toBeLessThanOrEqual(2);
  });

  it('keeps legacy effects reward-only but rejects malformed partial v2 payloads', () => {
    const legacy = { roundId: 'round', completedAt: 1, participantUserIds: ['stats-user'] };
    const effect = { type: 'drawbluff.game.completed', payload: legacy };
    expect(drawbluffEffectSchema.safeParse(effect).success).toBe(true);
    expect(
      drawbluffEffectSchema.safeParse({
        ...effect,
        payload: { ...legacy, completionVersion: 2 },
      }).success,
    ).toBe(false);
    expect(
      drawbluffEffectSchema.safeParse({
        ...effect,
        payload: { ...legacy, completionVersion: 2, stats: [] },
      }).success,
    ).toBe(false);
    expect(
      drawbluffEffectSchema.safeParse({
        ...effect,
        payload: {
          ...legacy,
          completionVersion: 2,
          stats: [{ userId: 'stats-user', gamesPlayed: 1, ...counts }],
        },
      }).success,
    ).toBe(true);
  });
});
