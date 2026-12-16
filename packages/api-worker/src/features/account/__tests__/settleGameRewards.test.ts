/** Real D1 reward transactions cover replay, daily thresholds, and concurrent games. */
import { LEVEL_UP_GOLDEN_PACKS } from '@game-judge/game-engine/product/rewards';
import { env } from 'cloudflare:test';
import { beforeEach, expect, it, vi } from 'vitest';

import { type GameRewardInput, publishGameRewards, settleGameRewards } from '../settleGameRewards';
import { createApplyStatsStatement } from '../settlementLedger';

const completedAt = Date.UTC(2026, 8, 18, 12);

it('retries account delivery using the committed reward after the room is gone', async () => {
  const publishUserEvent = vi
    .fn()
    .mockRejectedValueOnce(new Error('inbox unavailable'))
    .mockResolvedValue(undefined);
  const context = {
    bindings: env,
    roomIdentity: { roomId: 'finished-room', roomCode: '1234', creationId: 'creation' },
    createdRevision: 8,
    publishUserEvent,
  };
  const reward = {
    kind: 'completion' as const,
    gameType: 'pictionary' as const,
    roundId: 'round',
    completedAt,
    participantUserIds: ['reward-user'],
  };
  await expect(publishGameRewards(reward, context)).rejects.toThrow('inbox unavailable');
  await publishGameRewards(reward, context);
  expect(publishUserEvent.mock.calls[1]).toEqual(publishUserEvent.mock.calls[0]);
  expect(
    await env.DB.prepare(
      "SELECT xp, normal_packs, golden_packs FROM user_stats WHERE user_id = 'reward-user'",
    ).first(),
  ).toEqual({ xp: 15, normal_packs: 1, golden_packs: 1 });
});
function completion(
  settlementId: string,
  gameType: 'fibking' | 'pictionary' | 'undercover' | 'storyrelay' | 'drawguess' = 'fibking',
): GameRewardInput {
  return {
    settlementId,
    gameType,
    kind: 'completion',
    completedAt,
    participantUserIds: ['reward-user', 'reward-guest'],
  };
}

beforeEach(async () => {
  await env.DB.exec(
    'DELETE FROM product_game_reward_results; DELETE FROM product_game_reward_claims; DELETE FROM user_stats; DELETE FROM users;',
  );
  await env.DB.prepare(
    `INSERT INTO users (id, display_name, is_anonymous, created_at, updated_at)
    VALUES ('reward-user', 'Player', 0, datetime('now'), datetime('now')),
    ('reward-guest', 'Guest', 1, datetime('now'), datetime('now'))`,
  ).run();
});

it.each(['fibking', 'undercover'] as const)(
  'awards only registered %s humans and replays without changing balances',
  async (gameType) => {
    const input = completion('first', gameType);
    const results = await settleGameRewards(env.DB, input);
    expect(results).toEqual([
      {
        userId: 'reward-user',
        xpEarned: 5,
        newXp: 5,
        previousLevel: 0,
        newLevel: 0,
        normalPacksEarned: 1,
        goldenPacksEarned: 0,
      },
    ]);
    expect(await settleGameRewards(env.DB, input)).toEqual(results);
    await env.DB.prepare("UPDATE users SET is_anonymous = 0 WHERE id = 'reward-guest'").run();
    expect(await settleGameRewards(env.DB, input)).toEqual(results);
    expect(
      await env.DB.prepare("SELECT * FROM user_stats WHERE user_id = 'reward-guest'").first(),
    ).toBeNull();
    expect(
      await env.DB.prepare(
        "SELECT xp, normal_packs, games_played FROM user_stats WHERE user_id = 'reward-user'",
      ).first(),
    ).toEqual({ xp: 5, normal_packs: 1, games_played: 1 });
    await expect(
      settleGameRewards(env.DB, { ...input, completedAt: completedAt + 1 }),
    ).rejects.toThrow();
  },
);

it.each(['fibking', 'undercover'] as const)(
  'awards %s daily bonuses once across concurrent rounds, with a fresh day boundary',
  async (gameType) => {
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        settleGameRewards(env.DB, completion(`round-${index}`, gameType)),
      ),
    );
    expect(results.flat().reduce((total, result) => total + result.goldenPacksEarned, 0)).toBe(1);
    const [gallery] = await settleGameRewards(env.DB, completion('gallery', 'pictionary'));
    expect(gallery).toMatchObject({ xpEarned: 15, goldenPacksEarned: 1 });
    const [next] = await settleGameRewards(env.DB, {
      ...completion('gallery-next', 'pictionary'),
      completedAt: completedAt + 86_400_000,
    });
    // The day's first gallery (1 golden) also levels up (1 golden).
    expect(next).toMatchObject({
      newXp: 60,
      newLevel: 1,
      normalPacksEarned: 1,
      goldenPacksEarned: 2,
    });
  },
);

it('grants one level-up golden pack batch per level gained', async () => {
  // A single game earns at most one level today; a stored level behind its XP stands in for a
  // larger gain, so the shared level-up expression is exercised across two levels.
  await env.DB.prepare(
    `INSERT INTO user_stats (user_id, xp, level, updated_at)
     VALUES ('reward-user', 115, 0, datetime('now'))`,
  ).run();

  const [result] = await settleGameRewards(env.DB, completion('multi-level'));

  expect(result).toMatchObject({ newXp: 120, previousLevel: 0, newLevel: 2 });
  expect(result?.goldenPacksEarned).toBe(2 * LEVEL_UP_GOLDEN_PACKS);
});

it('counts Undercover daily completions independently from FibKing', async () => {
  for (let index = 0; index < 4; index += 1) {
    await settleGameRewards(env.DB, completion(`fibking-${index}`));
  }
  for (let index = 0; index < 5; index += 1) {
    const [result] = await settleGameRewards(
      env.DB,
      completion(`undercover-${index}`, 'undercover'),
    );
    expect(result.goldenPacksEarned).toBe(index === 4 ? 1 : 0);
  }
  expect(
    await env.DB.prepare(
      "SELECT xp, normal_packs, golden_packs FROM user_stats WHERE user_id = 'reward-user'",
    ).first(),
  ).toEqual({ xp: 45, normal_packs: 9, golden_packs: 1 });
});

it('settles Story Relay exactly once, excludes anonymous users and replays prior reward receipts', async () => {
  const previous = completion('previous-gallery', 'pictionary');
  const previousResults = await settleGameRewards(env.DB, previous);
  expect(await settleGameRewards(env.DB, previous)).toEqual(previousResults);
  const input = completion('story-round', 'storyrelay');
  const [first, replay] = await Promise.all([
    settleGameRewards(env.DB, input),
    settleGameRewards(env.DB, input),
  ]);
  expect(first).toEqual(replay);
  expect(first).toEqual([
    expect.objectContaining({
      userId: 'reward-user',
      xpEarned: 15,
      normalPacksEarned: 1,
      goldenPacksEarned: 1,
    }),
  ]);
  expect(
    await env.DB.prepare(
      "SELECT xp, games_played FROM user_stats WHERE user_id = 'reward-user'",
    ).first(),
  ).toEqual({ xp: 30, games_played: 2 });
  expect(
    await env.DB.prepare("SELECT * FROM user_stats WHERE user_id = 'reward-guest'").first(),
  ).toBeNull();
  expect(await env.DB.prepare('PRAGMA foreign_key_check').all()).toMatchObject({ results: [] });
});

it('settles DrawGuess completion with its registered rewards', async () => {
  const input = completion('drawguess-round', 'drawguess');
  const [first, replay] = await Promise.all([
    settleGameRewards(env.DB, input),
    settleGameRewards(env.DB, input),
  ]);
  expect(first).toEqual(replay);
  expect(first).toEqual([
    expect.objectContaining({
      userId: 'reward-user',
      xpEarned: 15,
      normalPacksEarned: 1,
    }),
  ]);
  expect(
    await env.DB.prepare("SELECT * FROM user_stats WHERE user_id = 'reward-guest'").first(),
  ).toBeNull();
});

it('delivers a delayed MVP to the surviving account exactly once', async () => {
  await env.DB.prepare(
    `INSERT INTO game_account_merges(source_id,target_id) VALUES ('old-wechat','reward-user')`,
  ).run();
  const input: GameRewardInput = {
    settlementId: 'merged-mvp',
    kind: 'mvp',
    gameType: 'werewolf',
    completedAt,
    participantUserIds: ['old-wechat'],
    humanPlayerCount: 6,
  };
  const first = await settleGameRewards(env.DB, input);
  expect(first).toMatchObject([{ userId: 'reward-user', goldenPacksEarned: 1 }]);
  expect(await settleGameRewards(env.DB, input)).toEqual(first);
  expect(
    await env.DB.prepare(
      "SELECT golden_packs,games_played FROM user_stats WHERE user_id='reward-user'",
    ).first(),
  ).toEqual({ golden_packs: 1, games_played: 0 });
});

it('replays recorded rewards without changing balances and keeps the daily reward index', async () => {
  const input = completion('recorded', 'pictionary');
  const results = await settleGameRewards(env.DB, input);
  await settleGameRewards(env.DB, completion('recorded-fibking'));
  await settleGameRewards(env.DB, {
    settlementId: 'recorded-mvp',
    kind: 'mvp',
    gameType: 'werewolf',
    completedAt,
    participantUserIds: ['reward-user'],
    humanPlayerCount: 8,
  });
  const stats = await env.DB.prepare(
    "SELECT * FROM user_stats WHERE user_id = 'reward-user'",
  ).first();
  expect(await settleGameRewards(env.DB, input)).toEqual(results);
  expect(
    await env.DB.prepare("SELECT * FROM user_stats WHERE user_id = 'reward-user'").first(),
  ).toEqual(stats);
  expect(await env.DB.prepare('PRAGMA foreign_key_check').all()).toMatchObject({ results: [] });
  expect(
    await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_product_game_reward_daily'",
    ).first(),
  ).not.toBeNull();
  expect(await settleGameRewards(env.DB, completion('after-recorded', 'undercover'))).toEqual([
    expect.objectContaining({ userId: 'reward-user', xpEarned: 5, normalPacksEarned: 1 }),
  ]);
});

it('adds MVP golden packs without XP or another completed game and preserves concurrent rewards', async () => {
  await Promise.all([
    settleGameRewards(env.DB, completion('gallery', 'pictionary')),
    settleGameRewards(env.DB, completion('fib')),
    settleGameRewards(env.DB, {
      settlementId: 'mvp',
      kind: 'mvp',
      gameType: 'werewolf',
      completedAt,
      participantUserIds: ['reward-user'],
      humanPlayerCount: 12,
    }),
  ]);
  expect(
    await env.DB.prepare(
      "SELECT xp, games_played, normal_packs, golden_packs FROM user_stats WHERE user_id = 'reward-user'",
    ).first(),
  ).toEqual({ xp: 20, games_played: 2, normal_packs: 2, golden_packs: 3 });
});

it('converts a ticket-era result row applied after the pack migration at 5 tickets per pack', async () => {
  await env.DB.prepare(
    "INSERT INTO product_game_reward_claims (id, input_json) VALUES ('legacy', '{}')",
  ).run();
  await env.DB.prepare(
    `INSERT INTO product_game_reward_results (
       settlement_id, user_id, game_type, reward_kind, reward_date, previous_xp, xp_earned, new_xp,
       previous_level, new_level, normal_draws_earned, golden_draws_earned, stats_applied
     ) VALUES ('legacy', 'reward-user', 'fibking', 'completion', '2026-09-18', 0, 5, 5, 0, 0, 6, 1, 0)`,
  ).run();
  await createApplyStatsStatement(env.DB, {
    resultsTable: 'product_game_reward_results',
    keyColumn: 'settlement_id',
    settlementKey: 'legacy',
    userId: 'reward-user',
    gamesPlayedSql: '1',
    trackSettledAt: false,
  }).run();
  expect(
    await env.DB.prepare(
      "SELECT normal_packs, golden_packs FROM user_stats WHERE user_id = 'reward-user'",
    ).first(),
  ).toEqual({ normal_packs: 2, golden_packs: 1 });
});

it('replays a ticket-era result row as the packs its balance received', async () => {
  const input = completion('ticket-era-replay');
  const [committed] = await settleGameRewards(env.DB, input);
  if (committed === undefined) throw new Error('Missing ticket-era reward result');
  await env.DB.prepare(
    `UPDATE product_game_reward_results
     SET normal_draws_earned = 6, golden_draws_earned = 1,
         normal_packs_earned = 0, golden_packs_earned = 0
     WHERE settlement_id = 'ticket-era-replay'`,
  ).run();

  // Reported with the same (n + 4) / 5 expression the balance applies.
  expect(await settleGameRewards(env.DB, input)).toEqual([
    { ...committed, normalPacksEarned: 2, goldenPacksEarned: 1 },
  ]);
});
