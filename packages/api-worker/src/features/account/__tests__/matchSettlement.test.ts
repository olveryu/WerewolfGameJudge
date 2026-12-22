import { getRoleCamp, type RoleId } from '@game-judge/game-engine/games/werewolf/public';
import type { MatchHistory } from '@game-judge/game-engine/platform/engine';
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import {
  DAILY_COMPLETION_GOLDEN_PACKS,
  type GAME_COMPLETION_REWARDS,
} from '@game-judge/game-engine/product/rewards';
import { applyD1Migrations, env } from 'cloudflare:test';
import { afterEach, expect, it, vi } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { seedFixtureWordCategories } from '../../../../test/wordCategories';
import { avalonStatsSettlement } from '../../../games/avalon/publicUserStats';
import { decryptoStatsSettlement } from '../../../games/decrypto/publicUserStats';
import { drawbluffStatsSettlement } from '../../../games/drawbluff/publicUserStats';
import { drawGuessStatsSettlement } from '../../../games/drawguess/publicUserStats';
import { fibStatsSettlement } from '../../../games/fibking/publicUserStats';
import { foreheadStatsSettlement } from '../../../games/forehead/publicUserStats';
import { pictionaryStatsSettlement } from '../../../games/pictionary/publicUserStats';
import { secrethitlerStatsSettlement } from '../../../games/secrethitler/publicUserStats';
import { spotmatchStatsSettlement } from '../../../games/spotmatch/publicUserStats';
import { storyRelayStatsSettlement } from '../../../games/storyrelay/publicUserStats';
import { undercoverStatsSettlement } from '../../../games/undercover/publicUserStats';
import { getWerewolfPublicUserStats } from '../../../games/werewolf/publicUserStats';
import { settleGameResults } from '../../../games/werewolf/settlement/settleGameResults';
import { settleMatch } from '../matchSettlement';
import { type GameStatsSettlement, settleGameRewards } from '../settleGameRewards';

const db = env.DB;
const start = Date.UTC(2026, 0, 1);
const roles: readonly RoleId[] = [
  'wolf',
  'wolf',
  'wolf',
  'wolf',
  'seer',
  'witch',
  'hunter',
  'guard',
  'villager',
  'villager',
  'villager',
  'villager',
];
const groups = Array.from({ length: env.MATCH_BENCHMARK ? 100 : 1 }, (_, group) =>
  Array.from(
    { length: 20 },
    (_, seat) => `00000000-0000-4000-8000-${String(group * 20 + seat).padStart(12, '0')}`,
  ),
);
const ids = groups[0].slice(0, 6);
const interactions = { flowersReceived: 1, eggsReceived: 0, tomatoesReceived: 0 };
type Game = keyof typeof GAME_COMPLETION_REWARDS;
const cases = {
  avalon: (users: string[]) =>
    avalonStatsSettlement(
      users.map((userId, i) => ({ userId, role: i === 0 ? 'merlin' : 'assassin', won: i === 0 })),
    ),
  undercover: (users: string[]) =>
    undercoverStatsSettlement(
      users.map((userId, i) => ({
        userId,
        role: i === 0 ? 'undercover' : 'civilian',
        won: i !== 0,
      })),
    ),
  fibking: (users: string[]) =>
    fibStatsSettlement(
      users.map((userId) => ({
        userId,
        gamesPlayed: 1,
        guesserRounds: 1,
        honestRounds: 0,
        fibberRounds: 0,
        honestFoundRounds: 1,
        honestRevealedRounds: 0,
        fibberRevealedCount: 0,
      })),
    ),
  pictionary: (users: string[]) =>
    pictionaryStatsSettlement(
      users.map((userId) => ({
        userId,
        gamesPlayed: 1,
        textSubmissions: 2,
        drawingSubmissions: 2,
      })),
    ),
  storyrelay: (users: string[]) =>
    storyRelayStatsSettlement(
      users.map((userId) => ({ userId, gamesPlayed: 1, paragraphsSubmitted: 2 })),
    ),
  drawguess: (users: string[]) =>
    drawGuessStatsSettlement(
      users.map((userId) => ({
        userId,
        gamesPlayed: 1,
        guessAttempts: 3,
        guessRounds: 2,
        guessedRounds: 1,
        guessTimeMs: 2000,
        guessTimedRounds: 1,
        drawingRounds: 1,
        guessedDrawingRounds: 1,
        totalScore: 7,
        ...interactions,
      })),
    ),
  drawbluff: (users: string[]) =>
    drawbluffStatsSettlement(
      users.map((userId) => ({
        userId,
        gamesPlayed: 1,
        correctGuesses: 1,
        votesCast: 2,
        fooledPlayers: 1,
        drawingGuesses: 1,
        ...interactions,
      })),
    ),
  spotmatch: (users: string[]) =>
    spotmatchStatsSettlement(
      users.map((userId, i) => ({
        userId,
        gamesPlayed: 1,
        wins: i === 0 ? 1 : 0,
        correctCards: 2,
        mistakes: 1,
      })),
    ),
  forehead: (users: string[]) =>
    foreheadStatsSettlement(
      users.map((userId, i) => ({
        userId,
        gamesPlayed: 1,
        solved: i < 2 ? 1 : 0,
        wins: i === 0 ? 1 : 0,
        asks: 3,
        mistakes: 1,
      })),
    ),
  decrypto: (users: string[]) =>
    decryptoStatsSettlement(
      users.map((userId, i) => ({ userId, gamesPlayed: 1, wins: i % 2 === 0 ? 1 : 0 })),
    ),
  secrethitler: (users: string[]) =>
    secrethitlerStatsSettlement(
      users.map((userId, i) => ({
        userId,
        gamesPlayed: 1,
        liberalWins: i % 2 === 0 ? 1 : 0,
        fascistWins: 0,
      })),
    ),
} satisfies Record<Game, (users: string[]) => GameStatsSettlement<{ userId: string }>>;

async function seed(database: D1Database, users: string[], registered = users.length) {
  await database.batch(
    users.map((id, i) =>
      database
        .prepare(
          `INSERT INTO users (id,is_anonymous,created_at,updated_at) VALUES (?,?,datetime('now'),datetime('now'))`,
        )
        .bind(id, Number(i >= registered)),
    ),
  );
}

afterEach(async () => {
  vi.useRealTimers();
  await db.exec(
    'DELETE FROM game_match_players; DELETE FROM game_matches; DELETE FROM product_game_reward_results; DELETE FROM product_game_reward_claims; DELETE FROM users;',
  );
});

function history(users: string[], practice = false): MatchHistory {
  return {
    practice,
    players: users.map((userId, seat) => ({
      userId,
      seat,
      role: null,
      team: null,
      outcome: null,
      score: null,
      details: null,
    })),
  };
}

function werewolf(database: D1Database, users: string[], effectId: string, legacy = false) {
  const participants = users.map((userId, seat) => ({ userId, role: roles[seat] }));
  return settleGameResults(
    effectId,
    {
      type: 'werewolf.game.ended',
      payload: {
        roomCode: '1234',
        finishedAt: start,
        participants,
        ...(!legacy && {
          history: {
            practice: users.length < 6,
            players: participants.map(({ userId, role }, seat) => ({
              userId,
              role,
              seat,
              team: getRoleCamp(role),
              score: null,
              outcome: null,
              details: null,
            })),
          },
        }),
      },
    },
    { DB: database },
  );
}

function completion(
  database: D1Database,
  gameType: Game,
  users: string[],
  settlementId: string,
  completedAt: number,
  legacy = false,
) {
  const stats: GameStatsSettlement<{ userId: string }> = cases[gameType](users);
  const input = { gameType, settlementId, completedAt, participantUserIds: users };
  if (legacy) return settleGameRewards(database, { ...input, kind: 'completion' }, stats);
  const players = history(users).players.map((p, i) => {
    const { userId, ...fact } = stats.facts[i];
    const details: Record<string, number> = {};
    for (const [key, value] of Object.entries(fact))
      if (typeof value === 'number') details[key] = value;
    return {
      ...p,
      userId,
      details,
      role: 'role' in fact && typeof fact.role === 'string' ? fact.role : null,
    };
  });
  return settleMatch(
    database,
    { ...input, roomCode: '1234', history: { practice: false, players } },
    stats,
  );
}

async function balances(database: D1Database) {
  return (
    await database
      .prepare(
        `SELECT user_id,xp,level,games_played,normal_packs,golden_packs,version
    FROM user_stats ORDER BY user_id`,
      )
      .all()
  ).results;
}

function summary(values: number[]) {
  values.sort((a, b) => a - b);
  return {
    mean: values.reduce((sum, n) => sum + n, 0) / values.length,
    p95: values[Math.ceil(values.length * 0.95) - 1],
    max: values.at(-1),
  };
}

const games: readonly (Game | 'werewolf')[] = [
  'werewolf',
  'avalon',
  'undercover',
  'fibking',
  'pictionary',
  'storyrelay',
  'drawguess',
  'drawbluff',
  'spotmatch',
  'secrethitler',
  'decrypto',
  'forehead',
];
it.runIf(env.MATCH_BENCHMARK)(
  'compares settlement costs on two migrated D1 databases',
  async ({ annotate }) => {
    const baseline = env.MATCH_BASELINE_DB;
    await applyD1Migrations(baseline, env.TEST_MIGRATIONS);
    await seedFixtureWordCategories(baseline);
    for (const database of [baseline, db]) await seed(database, groups.flat());
    for (const game of games) {
      const count = game === 'werewolf' ? 10_000 : 1000;
      const payouts: string[] = [];
      for (const database of [baseline, db]) {
        const legacy = database === baseline;
        const measured = createRowCountingDb(database);
        const before = (await database.prepare('SELECT 1').run()).meta.size_after;
        const reads: number[] = [],
          writes: number[] = [];
        for (let i = 0; i < count; i++) {
          const time = start + i * 60_000;
          vi.setSystemTime(time);
          const users = groups[Math.floor((i * groups.length) / count)].slice(
            0,
            game === 'werewolf' ? 12 : game === 'drawguess' ? 20 : 6,
          );
          const key = `${game}-00000000-0000-4000-9000-${String(i).padStart(12, '0')}`;
          measured.reset();
          const result =
            game === 'werewolf'
              ? await werewolf(measured.db, users, key, legacy)
              : await completion(measured.db, game, users, key, time, legacy);
          reads.push(measured.counts.rowsRead);
          writes.push(measured.counts.rowsWritten);
          const value = canonicalJson(result);
          if (legacy) payouts.push(value);
          else if (value !== payouts[i]) expect(value).toBe(payouts[i]);
        }
        vi.useRealTimers();
        const allocated = (await database.prepare('SELECT 1').run()).meta.size_after - before;
        await annotate(
          'D1 ' +
            JSON.stringify({
              game,
              legacy,
              count,
              allocated,
              reads: summary(reads),
              writes: summary(writes),
            }),
        );
      }
      expect(await balances(db)).toEqual(await balances(baseline));
    }
  },
  600_000,
);

it.each(games)('replays %s without adding stats or rewards', async (game) => {
  await seed(db, ids);
  const run = () =>
    game === 'werewolf' ? werewolf(db, ids, 'once') : completion(db, game, ids, 'once', start);
  const [first, second] = await Promise.all([run(), run()]);
  expect(first).toHaveLength(ids.length);
  expect(second).toEqual(first);
  expect(await balances(db)).toMatchObject(ids.map((user_id) => ({ user_id, games_played: 1 })));
  expect(await db.prepare('SELECT COUNT(*) AS n FROM game_match_players').first('n')).toBe(
    ids.length,
  );
});

it('updates the account on delivery without replacing the last settlement clock on a flat match', async () => {
  await seed(db, ids);
  vi.setSystemTime(start);
  await werewolf(db, ids, 'clock');
  vi.setSystemTime(start + 5000);
  await completion(db, 'avalon', ids, 'later', start + 1000);
  expect(
    await db
      .prepare('SELECT settled_at,updated_at FROM user_stats WHERE user_id=?')
      .bind(ids[0])
      .first(),
  ).toEqual({
    settled_at: new Date(start).toISOString(),
    updated_at: new Date(start + 5000).toISOString(),
  });
  expect(
    await db
      .prepare('SELECT visible_at FROM game_matches WHERE effect_id=?')
      .bind('later')
      .first('visible_at'),
  ).toBe(start + 1000);
});

it('keeps guests and practice seats but only counts registered formal games after two hours', async () => {
  await seed(db, ids, 5);
  vi.setSystemTime(start);
  expect(await werewolf(db, ids.slice(0, 5), 'practice')).toEqual([]);
  expect(await balances(db)).toEqual([]);
  expect(await werewolf(db, ids, 'formal')).toHaveLength(5);
  expect(
    await db.prepare('SELECT seat FROM game_match_players WHERE user_id IS NULL').first('seat'),
  ).toBe(5);
  const visible = start + 2 * 60 * 60 * 1000;
  expect(await getWerewolfPublicUserStats(ids[0], env, visible - 1)).toMatchObject({
    campStats: { total: 0 },
    nextVisibilityAt: visible,
  });
  expect(await getWerewolfPublicUserStats(ids[0], env, visible)).toMatchObject({
    campStats: { total: 1 },
    nextVisibilityAt: null,
  });
  await db.prepare('UPDATE users SET is_anonymous=0 WHERE id=?').bind(ids[5]).run();
  expect(await werewolf(db, ids, 'formal')).toHaveLength(5);
  await expect(werewolf(db, ids.slice(0, 5), 'formal')).rejects.toThrow(
    'match settlement conflict',
  );
});

it('uses the surviving account for delayed stats and the original Werewolf seat for reward verification', async () => {
  const target = groups[0][6];
  await seed(db, [...ids, target]);
  await db
    .prepare('INSERT INTO game_account_merges(source_id,target_id) VALUES (?,?)')
    .bind(ids[0], target)
    .run();
  await db.prepare('DELETE FROM users WHERE id=?').bind(ids[0]).run();
  const first = await werewolf(db, ids, 'merged');
  expect(first.map((row) => row.userId)).toEqual([...ids.slice(1), target]);
  expect(await werewolf(db, ids, 'merged')).toEqual(first);
  await completion(db, 'avalon', ids, 'late-avalon', start);
  expect(
    await db
      .prepare('SELECT games_played FROM avalon_user_stats WHERE user_id=?')
      .bind(target)
      .first('games_played'),
  ).toBe(1);
  const shared = await werewolf(db, [...ids, target], 'merged-shared');
  expect(shared.filter((row) => row.userId === target)).toHaveLength(1);
  expect(
    await db
      .prepare('SELECT games_played FROM user_stats WHERE user_id=?')
      .bind(target)
      .first('games_played'),
  ).toBe(3);
});

it('rejects a merge snapshot taken before a concurrent credit', async () => {
  await seed(db, ids);
  await werewolf(db, ids, 'concurrent');
  await expect(
    db
      .prepare('INSERT INTO game_account_merges(source_id,target_id) VALUES (?,?)')
      .bind(ids[0], ids[1])
      .run(),
  ).rejects.toThrow('account merge conflict: growth changed');
});

it('does not backfill a guest who registered between completion and delivery', async () => {
  await seed(db, ids);
  await db
    .prepare('UPDATE users SET guest_until_ms=? WHERE id=?')
    .bind(start + 1, ids[0])
    .run();
  expect(await werewolf(db, ids, 'guest-at-finish')).toHaveLength(5);
  expect(await completion(db, 'avalon', ids, 'guest-before', start)).toHaveLength(5);
  expect(await completion(db, 'avalon', ids, 'registered-after', start + 2)).toHaveLength(6);
  expect(
    await db
      .prepare('SELECT COUNT(*) AS n FROM game_match_players WHERE user_id=?')
      .bind(ids[0])
      .first('n'),
  ).toBe(1);
});

it('counts both ledgers toward daily rewards and resets at UTC+8 midnight', async () => {
  await seed(db, ids);
  const midnight = start + 16 * 3600_000;
  for (let i = 1; i <= 6; i++) {
    const result = await completion(db, 'spotmatch', ids, `mixed-${i}`, midnight - 1, i % 2 === 0);
    expect(result[0].goldenPacksEarned).toBe(i === 5 ? DAILY_COMPLETION_GOLDEN_PACKS : 0);
  }
  const next = await completion(db, 'spotmatch', ids, 'next', midnight);
  expect(next[0].goldenPacksEarned).toBe(0);
});

it('bounds reads for a returning 12-player table and preserves reward order on replay', async () => {
  const users = groups[0].slice(0, 12).reverse();
  await seed(db, users);
  await werewolf(db, users, 'first');
  const measured = createRowCountingDb(db);
  const rewards = await werewolf(measured.db, users, 'second');
  expect(rewards.map((reward) => reward.userId)).toEqual(users.toSorted());
  expect(measured.counts.rowsRead).toBeLessThanOrEqual(124);
  expect(measured.counts.rowsWritten).toBeLessThanOrEqual(63);
  measured.reset();
  expect(await werewolf(measured.db, users, 'second')).toEqual(rewards);
  // One reward read per seat plus the fixed match/duplicate-key lookups.
  expect(measured.counts.rowsRead).toBeLessThanOrEqual(users.length + 6);
  expect(measured.counts.rowsWritten).toBe(0);
});

it('rolls back the ledger and every credit if a seat is missing', async () => {
  await seed(db, ids.slice(0, 5));
  await expect(completion(db, 'avalon', ids, 'missing', start)).rejects.toThrow();
  expect(await balances(db)).toEqual([]);
  expect(await db.prepare('SELECT COUNT(*) AS n FROM game_matches').first('n')).toBe(0);
});

it('rejects a corrupted Werewolf pack grant on replay', async () => {
  await seed(db, ids);
  await werewolf(db, ids, 'damaged');
  await db.prepare('UPDATE game_match_players SET golden_packs_earned=99 WHERE seat=0').run();
  await expect(werewolf(db, ids, 'damaged')).rejects.toThrow('Inconsistent werewolf reward');
});

it('preserves non-author seats without accruing stats, and only pays the first formal completion', async () => {
  await seed(db, ids);
  const authors = ids.slice(1);
  const stats = cases.pictionary(authors);
  const run = (settlementId: string, practice: boolean) =>
    settleMatch(
      db,
      {
        gameType: 'pictionary',
        settlementId,
        roomCode: '1234',
        completedAt: start,
        participantUserIds: authors,
        history: history(ids, practice),
      },
      stats,
    );
  expect(await run('practice', true)).toEqual([]);
  expect(await balances(db)).toEqual([]);
  const results = await run('formal', false);
  expect(results.map((row) => row.userId)).toEqual(authors);
  expect(results[0].goldenPacksEarned).toBe(DAILY_COMPLETION_GOLDEN_PACKS);
  expect((await run('second', false))[0].goldenPacksEarned).toBe(0);
  expect(
    await db
      .prepare('SELECT COUNT(*) AS n FROM game_match_players WHERE user_id=? AND new_xp IS NULL')
      .bind(ids[0])
      .first('n'),
  ).toBe(3);
});
