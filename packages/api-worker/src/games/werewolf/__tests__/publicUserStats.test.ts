/**
 * Werewolf public statistics — integration tests
 *
 * Camp counts come from game_settlement_results plus the frozen legacy counts, behind the
 * two-hour visibility boundary. Runs in Workers runtime via @cloudflare/vitest-plugin with D1.
 */

import { env, SELF } from 'cloudflare:test';
import { SignJWT } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { getWerewolfPublicUserStats } from '../publicUserStats';

const JWT_SECRET = new TextEncoder().encode('e2e-test-jwt-secret-do-not-use-in-production');
const TARGET_USER_ID = 'camp-stats-target-user';
const VIEWER_USER_ID = 'camp-stats-viewer-user';
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
/**
 * Measured on local D1: 2 rows per visible settlement (index range plus row) and 2 rows for the
 * legacy and pending lookups — 4, 202 and 2002 rows for 1, 100 and 1000 games.
 */
const READ_BUDGET_PER_GAME = 2;
const READ_BUDGET_BASE = 2;
/**
 * Measured on local D1 with a frozen legacy row and one pending settlement: 11 rows on top of the
 * per-game slope (211 rows for 100 visible games) — four legacy primary-key lookups that now find
 * a row, and the pending range's first index entry.
 */
const READ_BUDGET_LEGACY_AND_PENDING_BASE = 11;
const ZERO_COUNTS = { wolf: 0, god: 0, villager: 0, third: 0 };

async function mintToken(userId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ sub: userId, ver: 0, iat: now, exp: now + 3600 })
    .setProtectedHeader({ alg: 'HS256' })
    .sign(JWT_SECRET);
}

async function getJson(path: string, token: string): Promise<Response> {
  return SELF.fetch(`https://test.local${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

interface CampStatsResponse {
  gameType: 'werewolf';
  campStats: { total: number; counts: Record<string, number> };
}

const werewolfStatsPath = `/api/games/werewolf/users/${TARGET_USER_ID}/stats`;

async function ensureUser(userId: string): Promise<void> {
  await env.DB.prepare(
    `INSERT OR REPLACE INTO users (id, display_name, is_anonymous, created_at, updated_at)
     VALUES (?, 'CampUser', 0, datetime('now'), datetime('now'))`,
  )
    .bind(userId)
    .run();
}

const INSERT_SETTLEMENT_COLUMNS = `INSERT INTO game_settlement_results (
  effect_id, user_id, room_code, participant_fingerprint, camp, previous_xp, xp_earned,
  new_xp, previous_level, new_level, normal_draws_earned, golden_draws_earned, settled_at
)`;

/** Insert one settlement result row settled at the given instant. */
async function insertSettlement(
  userId: string,
  effectId: string,
  camp: string,
  settledAtMs: number,
): Promise<void> {
  await env.DB.prepare(
    `${INSERT_SETTLEMENT_COLUMNS}
     VALUES (?, ?, '1234', 'fingerprint', ?, 0, 0, 0, 0, 0, 0, 0, ?)`,
  )
    .bind(effectId, userId, camp, new Date(settledAtMs).toISOString())
    .run();
}

/** Insert `count` long-visible god settlements for one user in a single statement. */
async function insertVisibleSettlements(userId: string, count: number): Promise<void> {
  await env.DB.prepare(
    `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < ?)
     ${INSERT_SETTLEMENT_COLUMNS}
     SELECT 'bulk-' || n, ?, '1234', 'fingerprint', 'god', 0, 0, 0, 0, 0, 0, 0,
       strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01T00:00:00.000Z', '+' || n || ' seconds')
     FROM seq`,
  )
    .bind(count, userId)
    .run();
}

beforeEach(async () => {
  await ensureUser(TARGET_USER_ID);
  await ensureUser(VIEWER_USER_ID);
  await env.DB.prepare('DELETE FROM game_settlement_results WHERE user_id = ?')
    .bind(TARGET_USER_ID)
    .run();
  await env.DB.prepare('DELETE FROM werewolf_legacy_camp_counts WHERE user_id = ?')
    .bind(TARGET_USER_ID)
    .run();
});

describe('camp statistics visibility', () => {
  it('self view also applies the 2h delay (hides recent games)', async () => {
    await insertSettlement(TARGET_USER_ID, 'r1', 'wolf', Date.now() - 60_000);
    await insertSettlement(TARGET_USER_ID, 'r2', 'god', Date.now() - 200 * 60_000);

    const res = await getJson(werewolfStatsPath, await mintToken(TARGET_USER_ID));
    expect(res.status).toBe(200);
    const body = await res.json<CampStatsResponse>();
    expect(body.gameType).toBe('werewolf');
    expect(body.campStats.total).toBe(1);
    expect(body.campStats.counts.god).toBe(1);
    expect(body.campStats.counts.wolf).toBe(0);
  });

  it('public view hides games settled less than 2 hours ago', async () => {
    await insertSettlement(TARGET_USER_ID, 'r1', 'wolf', Date.now() - 119 * 60_000);
    await insertSettlement(TARGET_USER_ID, 'r2', 'god', Date.now() - 121 * 60_000);

    const res = await getJson(werewolfStatsPath, await mintToken(VIEWER_USER_ID));
    expect(res.status).toBe(200);
    const body = await res.json<CampStatsResponse>();
    expect(body.campStats.total).toBe(1);
    expect(body.campStats.counts.god).toBe(1);
    expect(body.campStats.counts.wolf).toBe(0);
  });

  it('counts a game from exactly two hours after settlement and reports when it appears', async () => {
    const settledAtMs = Date.parse('2026-07-10T10:00:00.000Z');
    await insertSettlement(TARGET_USER_ID, 'boundary', 'villager', settledAtMs);

    await expect(
      getWerewolfPublicUserStats(TARGET_USER_ID, env, settledAtMs + TWO_HOURS_MS - 1),
    ).resolves.toEqual({
      gameType: 'werewolf',
      campStats: { total: 0, counts: ZERO_COUNTS },
      nextVisibilityAt: settledAtMs + TWO_HOURS_MS,
    });
    await expect(
      getWerewolfPublicUserStats(TARGET_USER_ID, env, settledAtMs + TWO_HOURS_MS),
    ).resolves.toEqual({
      gameType: 'werewolf',
      campStats: { total: 1, counts: { ...ZERO_COUNTS, villager: 1 } },
      nextVisibilityAt: null,
    });
  });

  it('adds frozen legacy counts to visible settlements', async () => {
    const nowMs = Date.parse('2026-07-10T12:00:00.000Z');
    await env.DB.prepare(
      `INSERT INTO werewolf_legacy_camp_counts
         (user_id, wolf_count, god_count, villager_count, third_count)
       VALUES (?, 2, 0, 0, 0)`,
    )
      .bind(TARGET_USER_ID)
      .run();
    await insertSettlement(TARGET_USER_ID, 'visible', 'god', nowMs - TWO_HOURS_MS - 1);

    await expect(getWerewolfPublicUserStats(TARGET_USER_ID, env, nowMs)).resolves.toEqual({
      gameType: 'werewolf',
      campStats: { total: 3, counts: { ...ZERO_COUNTS, wolf: 2, god: 1 } },
      nextVisibilityAt: null,
    });
  });

  it('returns zero counts and no pending visibility for a user without records', async () => {
    await expect(getWerewolfPublicUserStats(TARGET_USER_ID, env)).resolves.toEqual({
      gameType: 'werewolf',
      campStats: { total: 0, counts: ZERO_COUNTS },
      nextVisibilityAt: null,
    });
  });

  it.each([1, 100, 1000])('reads about two rows per settled game (%i games)', async (games) => {
    await insertVisibleSettlements(TARGET_USER_ID, games);
    const measured = createRowCountingDb(env.DB);

    const stats = await getWerewolfPublicUserStats(
      TARGET_USER_ID,
      { ...env, DB: measured.db },
      Date.parse('2026-07-10T12:00:00.000Z'),
    );

    expect(stats.campStats.counts.god).toBe(games);
    // Index range over this user's visible rows plus a constant for the legacy lookups and the
    // empty pending range; scanning other users' rows would exceed it.
    expect(measured.counts.rowsRead).toBeLessThanOrEqual(
      READ_BUDGET_PER_GAME * games + READ_BUDGET_BASE,
    );
    expect(measured.counts.rowsWritten).toBe(0);
  });

  it('adds a constant for a frozen legacy row and a pending settlement (100 games)', async () => {
    const nowMs = Date.parse('2026-07-10T12:00:00.000Z');
    await insertVisibleSettlements(TARGET_USER_ID, 100);
    await insertSettlement(TARGET_USER_ID, 'pending', 'wolf', nowMs - 60_000);
    await env.DB.prepare(
      `INSERT INTO werewolf_legacy_camp_counts
         (user_id, wolf_count, god_count, villager_count, third_count) VALUES (?, 1, 2, 3, 4)`,
    )
      .bind(TARGET_USER_ID)
      .run();
    const measured = createRowCountingDb(env.DB);

    const stats = await getWerewolfPublicUserStats(
      TARGET_USER_ID,
      { ...env, DB: measured.db },
      nowMs,
    );

    expect(stats.campStats.counts).toEqual({ wolf: 1, god: 102, villager: 3, third: 4 });
    expect(stats.nextVisibilityAt).toBe(nowMs - 60_000 + TWO_HOURS_MS);
    expect(measured.counts.rowsRead).toBeLessThanOrEqual(
      READ_BUDGET_PER_GAME * 100 + READ_BUDGET_LEGACY_AND_PENDING_BASE,
    );
    expect(measured.counts.rowsWritten).toBe(0);
  });

  it('keeps platform profile and growth payloads free of game statistics', async () => {
    const token = await mintToken(TARGET_USER_ID);
    const profileRes = await getJson(`/api/user/${TARGET_USER_ID}/profile`, token);
    const growthRes = await getJson('/api/user/stats', token);
    const profileBody = await profileRes.json<Record<string, unknown>>();
    const growthBody = await growthRes.json<Record<string, unknown>>();

    expect(profileBody).not.toHaveProperty('campStats');
    expect(growthBody).not.toHaveProperty('campStats');
  });

  it('rejects an unregistered game type before module dispatch', async () => {
    const res = await getJson(
      `/api/games/unregistered/users/${TARGET_USER_ID}/stats`,
      await mintToken(VIEWER_USER_ID),
    );
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({
      success: false,
      reason: 'GAME_TYPE_NOT_FOUND',
    });
  });
});
