/** POST /gacha/open: one pack per request, its floor, its balance, and its replay record. */

import {
  PACK_FLOOR,
  PACK_SIZE,
  parseGachaOpenResponse,
  RARITIES,
} from '@game-judge/game-engine/product/rewards';
import { env, SELF } from 'cloudflare:test';
import { SignJWT } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';

const USER_ID = 'gacha-pack-user';

async function mintToken(userId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ ver: 0 })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(new TextEncoder().encode(env.JWT_SECRET));
}

async function post(path: string, body: unknown): Promise<Response> {
  return SELF.fetch(`https://test.local/api/gacha/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await mintToken(USER_ID)}`,
    },
    body: JSON.stringify(body),
  });
}

async function seedStats(normalPacks: number, goldenPacks: number): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO user_stats (user_id, normal_packs, golden_packs, updated_at)
     VALUES (?, ?, ?, datetime('now'))`,
  )
    .bind(USER_ID, normalPacks, goldenPacks)
    .run();
}

async function readBalances(): Promise<{ normal_packs: number; golden_packs: number }> {
  const row = await env.DB.prepare(
    'SELECT normal_packs, golden_packs FROM user_stats WHERE user_id = ?',
  )
    .bind(USER_ID)
    .first<{ normal_packs: number; golden_packs: number }>();
  if (row === null) throw new Error(`Expected stats for ${USER_ID}`);
  return row;
}

async function readLastMutation(): Promise<unknown> {
  const row = await env.DB.prepare('SELECT last_gacha_mutation FROM user_stats WHERE user_id = ?')
    .bind(USER_ID)
    .first<{ last_gacha_mutation: string | null }>();
  if (row === null) throw new Error(`Expected stats for ${USER_ID}`);
  return row.last_gacha_mutation === null ? null : JSON.parse(row.last_gacha_mutation);
}

beforeEach(async () => {
  await env.DB.exec('DELETE FROM user_stats;');
  await env.DB.exec('DELETE FROM users;');
  await env.DB.prepare(
    `INSERT INTO users (id, is_anonymous, created_at, updated_at)
     VALUES (?, 0, datetime('now'), datetime('now'))`,
  )
    .bind(USER_ID)
    .run();
});

describe('POST /gacha/open', () => {
  it.each(['normal', 'golden'] as const)(
    'opens one %s pack: five cards over its floor, one pack off, the pack remembered for replay',
    async (packType) => {
      await seedStats(3, 2);
      const idempotencyKey = crypto.randomUUID();
      const response = await post('open', { packType, idempotencyKey });
      expect(response.status).toBe(200);
      const pack = parseGachaOpenResponse(await response.json());
      expect(pack).toMatchObject({ packId: idempotencyKey, packType });
      expect(pack.cards).toHaveLength(PACK_SIZE);
      const floor = RARITIES.indexOf(PACK_FLOOR[packType]);
      expect(pack.cards.some((card) => RARITIES.indexOf(card.rarity) >= floor)).toBe(true);

      const expected =
        packType === 'normal'
          ? { normal_packs: 2, golden_packs: 2 }
          : { normal_packs: 3, golden_packs: 1 };
      expect(pack.remaining).toEqual({
        normalPacks: expected.normal_packs,
        goldenPacks: expected.golden_packs,
      });
      expect(await readBalances()).toEqual(expected);

      expect(await readLastMutation()).toEqual({
        key: idempotencyKey,
        operation: 'open',
        requestJson: JSON.stringify({ packType }),
        response: pack,
      });
    },
  );

  it('replays the same pack for the same key without opening another', async () => {
    await seedStats(2, 0);
    const body = { packType: 'normal', idempotencyKey: crypto.randomUUID() };
    const first = parseGachaOpenResponse(await (await post('open', body)).json());
    const replay = await post('open', body);
    expect(replay.status).toBe(200);
    expect(parseGachaOpenResponse(await replay.json())).toEqual(first);
    expect(await readBalances()).toEqual({ normal_packs: 1, golden_packs: 0 });
  });

  it('refuses a pack the user does not have', async () => {
    await seedStats(0, 1);
    const response = await post('open', {
      packType: 'normal',
      idempotencyKey: crypto.randomUUID(),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ success: false, reason: 'INSUFFICIENT_PACKS' });
    expect(await readBalances()).toEqual({ normal_packs: 0, golden_packs: 1 });
    expect(await readLastMutation()).toBeNull();
  });

  it('rejects a body that asks for more than one pack', async () => {
    await seedStats(5, 0);
    const response = await post('open', {
      packType: 'normal',
      count: 2,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(response.status).toBe(400);
    expect(await readBalances()).toEqual({ normal_packs: 5, golden_packs: 0 });
  });
});

describe('POST /gacha/draw (removed)', () => {
  it('is no longer routed', async () => {
    await seedStats(5, 5);
    const response = await post('draw', {
      drawType: 'normal',
      count: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(response.status).toBe(404);
    expect(await readBalances()).toEqual({ normal_packs: 5, golden_packs: 5 });
  });
});
