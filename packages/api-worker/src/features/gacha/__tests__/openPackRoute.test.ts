/** POST /gacha/open: one pack per request, its floor, its history rows, and the retired draw route. */

import {
  PACK_FLOOR,
  PACK_SIZE,
  parseGachaLegacyDrawResponse,
  parseGachaOpenResponse,
  RARITIES,
  REWARD_POOL,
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

interface HistoryRow {
  readonly draw_type: string;
  readonly pack_id: string | null;
  readonly pity_count: number;
  readonly is_pity_triggered: number;
  readonly rarity: string;
  readonly reward_id: string;
}

async function readHistory(): Promise<readonly HistoryRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT draw_type, pack_id, pity_count, is_pity_triggered, rarity, reward_id FROM draw_history
     WHERE user_id = ? ORDER BY pity_count`,
  )
    .bind(USER_ID)
    .all<HistoryRow>();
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

describe('POST /gacha/open', () => {
  it.each(['normal', 'golden'] as const)(
    'opens one %s pack: five cards over its floor, one pack off, five history rows',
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

      const history = await readHistory();
      expect(history).toEqual(
        pack.cards.map((card, index) => ({
          draw_type: packType,
          pack_id: idempotencyKey,
          pity_count: index,
          is_pity_triggered: card.isPityTriggered ? 1 : 0,
          rarity: card.rarity,
          reward_id: card.rewardId,
        })),
      );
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
    expect(await readHistory()).toHaveLength(PACK_SIZE);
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
    expect(await readHistory()).toHaveLength(0);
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

describe('POST /gacha/draw (retired)', () => {
  it('answers 410 when no ticket-era draw was committed under the key', async () => {
    await seedStats(5, 5);
    const response = await post('draw', {
      drawType: 'normal',
      count: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({ success: false, reason: 'GONE' });
    expect(await readBalances()).toEqual({ normal_packs: 5, golden_packs: 5 });
    expect(await readHistory()).toHaveLength(0);
  });

  it('replays a ticket-era draw committed before the migration', async () => {
    await seedStats(1, 0);
    const reward = REWARD_POOL[0];
    if (reward === undefined) throw new Error('Reward catalog must not be empty');
    const stored = parseGachaLegacyDrawResponse({
      results: [
        {
          rarity: reward.rarity,
          rewardType: reward.type,
          rewardId: reward.id,
          isNew: true,
          isPityTriggered: false,
          isDuplicate: false,
          shardsAwarded: 0,
        },
      ],
      totalShardsAwarded: 0,
      remaining: { normalDraws: 4, goldenDraws: 0 },
    });
    const idempotencyKey = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO idempotency_keys
         (key, user_id, claim_id, operation, is_applied, response, created_at, request_json)
       VALUES (?, ?, ?, 'draw', 1, ?, datetime('now'), ?)`,
    )
      .bind(
        idempotencyKey,
        USER_ID,
        crypto.randomUUID(),
        JSON.stringify(stored),
        JSON.stringify({ drawType: 'normal', count: 1 }),
      )
      .run();

    const response = await post('draw', { drawType: 'normal', count: 1, idempotencyKey });
    expect(response.status).toBe(200);
    expect(parseGachaLegacyDrawResponse(await response.json())).toEqual(stored);
    expect(await readBalances()).toEqual({ normal_packs: 1, golden_packs: 0 });
  });
});
