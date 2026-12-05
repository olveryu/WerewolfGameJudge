/** Five-pull pity on the draw route: the stored count, the 「保底」 tag and the history row. */

import {
  LEGACY_MULTI_DRAW,
  parseGachaDrawResponse,
  PITY_THRESHOLD,
} from '@game-judge/game-engine/product/rewards';
import { env, SELF } from 'cloudflare:test';
import { SignJWT } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';

const USER_ID = 'gacha-pity-user';

async function mintToken(userId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ ver: 0 })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(new TextEncoder().encode(env.JWT_SECRET));
}

async function draw(token: string, count: number): Promise<Response> {
  return SELF.fetch('https://test.local/api/gacha/draw', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      drawType: 'normal',
      count,
      idempotencyKey: crypto.randomUUID(),
    }),
  });
}

async function seedStats(normalPity: number, normalDraws = PITY_THRESHOLD): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO user_stats (user_id, normal_draws, normal_pity, updated_at)
     VALUES (?, ?, ?, datetime('now'))`,
  )
    .bind(USER_ID, normalDraws, normalPity)
    .run();
}

async function readPity(): Promise<number> {
  const row = await env.DB.prepare('SELECT normal_pity FROM user_stats WHERE user_id = ?')
    .bind(USER_ID)
    .first<{ normal_pity: number }>();
  if (row === null) throw new Error(`Expected stats for ${USER_ID}`);
  return row.normal_pity;
}

async function readHistory(): Promise<
  readonly { pity_count: number; is_pity_triggered: number; rarity: string }[]
> {
  const { results } = await env.DB.prepare(
    `SELECT pity_count, is_pity_triggered, rarity FROM draw_history
     WHERE user_id = ? ORDER BY rowid`,
  )
    .bind(USER_ID)
    .all<{ pity_count: number; is_pity_triggered: number; rarity: string }>();
  return results;
}

beforeEach(async () => {
  await env.DB.exec('DELETE FROM draw_history;');
  await env.DB.exec('DELETE FROM idempotency_keys;');
  await env.DB.exec('DELETE FROM user_stats;');
  await env.DB.exec('DELETE FROM users;');
  await env.DB.prepare(
    `INSERT INTO users (id, is_anonymous, created_at, updated_at)
     VALUES (?, 0, datetime('now'), datetime('now'))`,
  )
    .bind(USER_ID)
    .run();
});

describe('gacha draw pity', () => {
  // A count at or past the threshold is what the old worker could still write during the deploy
  // window: the route treats it as a pity draw and the count converges.
  it.each([0, PITY_THRESHOLD - 1, 9])(
    'a five-pull from stored count %i holds a rare+ card and tags only floor-raised cards',
    async (startPity) => {
      await seedStats(startPity);
      const response = await draw(await mintToken(USER_ID), PITY_THRESHOLD);
      expect(response.status).toBe(200);
      const { results } = parseGachaDrawResponse(await response.json());
      expect(results).toHaveLength(PITY_THRESHOLD);
      expect(results.some((result) => result.rarity !== 'common')).toBe(true);
      if (startPity >= PITY_THRESHOLD - 1) {
        expect(results[0]?.rarity).not.toBe('common');
      }
      for (const result of results) {
        // The floor raises a pity draw to exactly rare; a natural rare+ is never tagged.
        if (result.isPityTriggered) expect(result.rarity).toBe('rare');
      }

      const history = await readHistory();
      expect(history).toHaveLength(PITY_THRESHOLD);
      expect(history.map((row) => row.is_pity_triggered)).toEqual(
        results.map((result) => (result.isPityTriggered ? 1 : 0)),
      );
      expect(history[0]?.pity_count).toBe(startPity);
      expect(await readPity()).toBeLessThan(PITY_THRESHOLD);
    },
  );

  // Phase 1 still serves a ten-draw an older client sends or replays: every pity window in it
  // holds its rare+ card, and the stored count stays in the new range.
  it('serves a legacy ten-draw with one rare+ card per pity window', async () => {
    await seedStats(0, LEGACY_MULTI_DRAW);
    const response = await draw(await mintToken(USER_ID), LEGACY_MULTI_DRAW);
    expect(response.status).toBe(200);
    const { results } = parseGachaDrawResponse(await response.json());
    expect(results).toHaveLength(LEGACY_MULTI_DRAW);
    for (let start = 0; start < LEGACY_MULTI_DRAW; start += PITY_THRESHOLD) {
      const window = results.slice(start, start + PITY_THRESHOLD);
      expect(window.some((result) => result.rarity !== 'common')).toBe(true);
    }
    expect(await readHistory()).toHaveLength(LEGACY_MULTI_DRAW);
    expect(await readPity()).toBeLessThan(PITY_THRESHOLD);
  });
});
