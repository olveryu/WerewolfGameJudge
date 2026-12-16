import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { issueTokenPair } from '../../auth/tokenAuth';
import { getMatchDetail, listMatchHistory, parseHistoryCursor } from '../matchHistory';

const db = env.DB;
const completedAt = Date.UTC(2025, 0, 1);
const visibleAt = completedAt + 7_200_000;
const visitor = {
  targetId: 'target',
  viewerId: 'visitor',
  gameType: 'werewolf',
  now: visibleAt,
} as const;
const self = { ...visitor, viewerId: 'target' };

beforeEach(async () => {
  await db
    .prepare(
      `INSERT INTO users (id, display_name, is_anonymous, created_at, updated_at)
    SELECT value, value, value = 'guest', datetime('now'), datetime('now')
    FROM json_each('["target","peer","visitor","guest"]')`,
    )
    .run();
});

afterEach(async () => {
  await db.exec('DELETE FROM game_match_players; DELETE FROM game_matches; DELETE FROM users;');
});

async function seed(count: number) {
  await db.batch([
    db
      .prepare(
        `WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < ?1)
      INSERT INTO game_matches
        (id, effect_id, fingerprint, game_type, room_code, player_count, completed_at, visible_at, practice, applied)
      SELECT i, 'private-' || i, x'00', 'werewolf', '1234', 3, ?2, ?3, i = ?1, 1 FROM ids
    `,
      )
      .bind(count, completedAt, visibleAt),
    db.prepare(`INSERT INTO game_match_players
      (match_id, seat, user_id, game_type, completed_at, role_id, team)
      SELECT id, 1, 'target', game_type, completed_at, 'seer', 'god' FROM game_matches`),
    db.prepare(`INSERT INTO game_match_players
      (match_id, seat, user_id, game_type, completed_at, role_id, team)
      SELECT id, 0, 'peer', game_type, completed_at, 'wolf', 'wolf' FROM game_matches WHERE id = 1`),
    db.prepare(`INSERT INTO game_match_players
      (match_id, seat, user_id, game_type, completed_at, role_id, team)
      SELECT id, 2, NULL, game_type, completed_at, 'villager', 'villager' FROM game_matches WHERE id = 1`),
  ]);
}

async function request(suffix = '', viewerId = 'visitor', game = 'werewolf') {
  const url = `https://test.local/api/games/${game}/users/target/history${suffix}`;
  if (!viewerId) return SELF.fetch(url);
  const token = await issueTokenPair(viewerId, env, 0);
  return SELF.fetch(url, { headers: { Authorization: `Bearer ${token.access_token}` } });
}

it('guards both routes and rejects invalid games, cursors and IDs', async () => {
  for (const path of ['', '/1']) {
    expect((await request(path, '')).status).toBe(401);
    expect((await request(path, 'guest')).status).toBe(403);
    expect((await request(path, 'visitor', 'unknown')).status).toBe(404);
  }
  for (const path of ['?cursor=bad', '?cursor=', '/1e1', '/9007199254740992']) {
    expect((await request(path)).status).toBe(400);
  }
});

it('returns only public results, with current profiles, independent viewer markers and unlinked seats', async () => {
  await seed(1);
  await db
    .prepare(`UPDATE users SET display_name='New', avatar_url='avatar' WHERE id='target'`)
    .run();
  const targetSeat = {
    seat: 1,
    role: 'seer',
    team: 'god',
    outcome: null,
    score: null,
    details: null,
  };
  expect(await (await request()).json()).toEqual({
    items: [{ ...targetSeat, matchId: '1', completedAt, playerCount: 3, practice: true }],
    nextCursor: null,
  });
  expect(await (await request('/1', 'peer')).json()).toEqual({
    matchId: '1',
    completedAt,
    roomCode: '1234',
    practice: true,
    players: [
      {
        ...targetSeat,
        seat: 0,
        role: 'wolf',
        team: 'wolf',
        displayName: 'peer',
        avatarUrl: null,
        isTarget: false,
        isSelf: true,
      },
      { ...targetSeat, displayName: 'New', avatarUrl: 'avatar', isTarget: true, isSelf: false },
      {
        ...targetSeat,
        seat: 2,
        role: 'villager',
        team: 'villager',
        displayName: null,
        avatarUrl: null,
        isTarget: false,
        isSelf: false,
      },
    ],
  });
  await db.prepare(`DELETE FROM users WHERE id='peer'`).run();
  expect((await getMatchDetail(db, self, 1))?.players[0]).toMatchObject({
    role: 'wolf',
    displayName: null,
  });
  expect((await request('/1', 'visitor', 'avalon')).status).toBe(404);
});

it('filters unapplied and delayed matches before ranking and denies expired links and stale cursors', async () => {
  await seed(17);
  await db.prepare('UPDATE game_matches SET applied=0 WHERE id=17').run();
  await db.prepare('UPDATE game_matches SET visible_at=visible_at+1 WHERE id=16').run();
  for (const scope of [self, visitor]) {
    const early = { ...scope, now: visibleAt - 1 };
    expect((await listMatchHistory(db, early)).items).toEqual([]);
    expect(await getMatchDetail(db, early, 1)).toBeNull();
    expect(await getMatchDetail(db, scope, 16)).toBeNull();
    expect(await getMatchDetail(db, scope, 17)).toBeNull();
  }
  expect(await getMatchDetail(db, visitor, 1)).not.toBeNull();
  const now = visibleAt + 1;
  const later = { ...visitor, now };
  expect(await getMatchDetail(db, later, 1)).toBeNull();
  expect((await request('/1')).status).toBe(404);
  expect(await getMatchDetail(db, { ...self, now }, 1)).not.toBeNull();
  expect(await getMatchDetail(db, { ...later, targetId: 'peer' }, 1)).not.toBeNull();
  expect(await getMatchDetail(db, { ...later, targetId: 'peer' }, 2)).toBeNull();
  expect((await listMatchHistory(db, later, { completedAt, matchId: 2 })).items).toEqual([]);
});

it('shows non-Werewolf scores and numeric breakdowns immediately', async () => {
  await seed(1);
  await db.batch([
    db.prepare(`UPDATE game_matches SET game_type='drawguess', visible_at=completed_at`),
    db.prepare(`UPDATE game_match_players SET game_type='drawguess', role_id=NULL, team=NULL,
      score=0, details='{"guessedRounds":0}'`),
  ]);
  const scope = { ...visitor, now: completedAt, gameType: 'drawguess' } as const;
  const result = { score: 0, details: { guessedRounds: 0 }, role: null, outcome: null };
  expect((await listMatchHistory(db, scope)).items[0]).toMatchObject(result);
  expect((await getMatchDetail(db, scope, 1))?.players[1]).toMatchObject(result);
});

it.each([100, 1_000, 10_000])(
  'bounds reads on %i tied matches, including deep self pages',
  async (count) => {
    await seed(count);
    await db.batch([
      db.prepare(`INSERT INTO users (id, is_anonymous, created_at, updated_at)
      SELECT 'player-' || value, 0, datetime('now'), datetime('now')
      FROM json_each('[0,2,3,4,5,6,7,8,9,10,11]')`),
      db.prepare(`UPDATE game_matches SET player_count=12, practice=0 WHERE id=?`).bind(count - 1),
      db
        .prepare(
          `INSERT INTO game_match_players (match_id, seat, user_id, game_type, completed_at)
      SELECT game_matches.id, value, 'player-' || value, game_type, completed_at
      FROM game_matches CROSS JOIN json_each('[0,2,3,4,5,6,7,8,9,10,11]')
      WHERE game_matches.id=?`,
        )
        .bind(count - 1),
      db.prepare(`INSERT INTO game_matches
      (effect_id, fingerprint, game_type, room_code, player_count, completed_at, visible_at, practice, applied)
      SELECT 'delayed-' || id, x'00', game_type, room_code, player_count, completed_at+1, visible_at+1, practice, 1
      FROM game_matches`),
      db
        .prepare(
          `INSERT INTO game_match_players (match_id, seat, user_id, game_type, completed_at)
      SELECT id, 1, 'target', game_type, completed_at FROM game_matches WHERE id>?`,
        )
        .bind(count),
    ]);
    const measured = createRowCountingDb(db);
    function budget(max: number) {
      expect(measured.counts.rowsWritten).toBe(0);
      expect(measured.counts.rowsRead).toBeLessThanOrEqual(max);
      measured.reset();
    }
    const first = await listMatchHistory(measured.db, visitor);
    expect(first.items).toHaveLength(10);
    expect(first.items[0]).toMatchObject({ matchId: String(count), practice: true });
    budget(50);
    const cursor = parseHistoryCursor(first.nextCursor ?? '');
    if (!cursor) throw new Error('Expected a second page');
    const second = await listMatchHistory(measured.db, visitor, cursor);
    expect(second.items.map((row) => row.matchId)).toEqual(
      Array.from({ length: 5 }, (_, i) => String(count - 10 - i)),
    );
    expect(second.nextCursor).toBeNull();
    budget(50);
    expect(await getMatchDetail(measured.db, visitor, 1)).toBeNull();
    budget(50);
    expect((await getMatchDetail(measured.db, visitor, count - 1))?.players).toHaveLength(12);
    budget(85);
    expect((await listMatchHistory(measured.db, self)).items).toHaveLength(10);
    budget(25);
    const deep = await listMatchHistory(measured.db, self, { completedAt, matchId: 11 });
    expect(deep.items.at(-1)?.matchId).toBe('1');
    budget(25);
    expect((await getMatchDetail(measured.db, self, 1))?.players).toHaveLength(3);
    budget(15);
  },
);
