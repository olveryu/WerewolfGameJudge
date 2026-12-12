/** Gacha replay from user_stats.last_gacha_mutation: ownership, conflicts, corrupt payloads, races. */

import {
  PACK_SIZE,
  parseGachaOpenResponse,
  REWARD_POOL_BY_ID,
} from '@game-judge/game-engine/product/rewards';
import { env, SELF } from 'cloudflare:test';
import { SignJWT } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';

const USER_ID = 'gacha-idempotency-user';
const OTHER_USER_ID = 'gacha-idempotency-other-user';
const IDEMPOTENCY_KEY = '00000000-0000-4000-8000-000000000001';
const SECOND_IDEMPOTENCY_KEY = '00000000-0000-4000-8000-000000000002';

async function mintToken(userId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ ver: 0 })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(new TextEncoder().encode(env.JWT_SECRET));
}

async function open(
  token: string,
  idempotencyKey: string = IDEMPOTENCY_KEY,
  packType: 'normal' | 'golden' = 'normal',
): Promise<Response> {
  return SELF.fetch('https://test.local/api/gacha/open', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ packType, idempotencyKey }),
  });
}

async function exchange(token: string, idempotencyKey: string): Promise<Response> {
  return SELF.fetch('https://test.local/api/gacha/exchange', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ rewardId: 'avenger', idempotencyKey }),
  });
}

async function seedStats(userId: string, normalPacks: number = 5): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO user_stats (user_id, normal_packs, updated_at)
     VALUES (?, ?, datetime('now'))`,
  )
    .bind(userId, normalPacks)
    .run();
}

/** Seed a stats row whose remembered mutation is `raw` (as the column stores it). */
async function seedLastMutation(
  userId: string,
  raw: string,
  normalPacks: number = 4,
): Promise<void> {
  await seedStats(userId, normalPacks);
  await env.DB.prepare('UPDATE user_stats SET last_gacha_mutation = ? WHERE user_id = ?')
    .bind(raw, userId)
    .run();
}

function rememberedOpen(
  response: unknown,
  requestJson: string = JSON.stringify({ packType: 'normal' }),
) {
  return JSON.stringify({ key: IDEMPOTENCY_KEY, operation: 'open', requestJson, response });
}

function avenger() {
  const reward = REWARD_POOL_BY_ID.get('avenger');
  if (reward === undefined) throw new Error('Expected avenger reward fixture');
  return reward;
}

/** A committed open response: five copies of one card. */
function storedPack(remaining: { normalPacks: number; goldenPacks: number }) {
  const reward = avenger();
  const card = {
    rarity: reward.rarity,
    rewardType: reward.type,
    rewardId: reward.id,
    isNew: true,
    isPityTriggered: false,
    isDuplicate: false,
    shardsAwarded: 0,
  };
  return {
    packId: IDEMPOTENCY_KEY,
    packType: 'normal',
    cards: Array.from({ length: PACK_SIZE }, () => card),
    totalShardsAwarded: 0,
    remaining,
  };
}

async function readStats(userId: string): Promise<{
  normal_packs: number;
  version: number;
  last_key: string | null;
}> {
  const row = await env.DB.prepare(
    `SELECT normal_packs, version, json_extract(last_gacha_mutation, '$.key') AS last_key
     FROM user_stats WHERE user_id = ?`,
  )
    .bind(userId)
    .first<{ normal_packs: number; version: number; last_key: string | null }>();
  if (row === null) throw new Error(`Expected stats for ${userId}`);
  return row;
}

beforeEach(async () => {
  await env.DB.exec('DELETE FROM user_stats;');
  await env.DB.exec('DELETE FROM users;');
  await env.DB.prepare(
    `INSERT INTO users (id, is_anonymous, created_at, updated_at)
     VALUES (?, 0, datetime('now'), datetime('now')), (?, 0, datetime('now'), datetime('now'))`,
  )
    .bind(USER_ID, OTHER_USER_ID)
    .run();
});

describe('gacha replay', () => {
  it('rejects changed open parameters under the same key without another debit', async () => {
    await seedStats(USER_ID);
    const token = await mintToken(USER_ID);
    expect((await open(token)).status).toBe(200);
    const changed = await open(token, IDEMPOTENCY_KEY, 'golden');
    expect(changed.status).toBe(409);
    await expect(changed.json()).resolves.toEqual({ success: false, reason: 'CONFLICT' });
    await expect(readStats(USER_ID)).resolves.toEqual({
      normal_packs: 4,
      version: 1,
      last_key: IDEMPOTENCY_KEY,
    });
  });

  it('rejects anonymous guest accounts on open and exchange without debit', async () => {
    await seedStats(USER_ID);
    await env.DB.prepare('UPDATE users SET is_anonymous = 1 WHERE id = ?').bind(USER_ID).run();
    const token = await mintToken(USER_ID);

    const openRes = await open(token);
    expect(openRes.status).toBe(403);
    await expect(openRes.json()).resolves.toEqual({
      success: false,
      reason: 'ANONYMOUS_NOT_SUPPORTED',
    });

    const exchangeRes = await exchange(token, IDEMPOTENCY_KEY);
    expect(exchangeRes.status).toBe(403);
    await expect(exchangeRes.json()).resolves.toEqual({
      success: false,
      reason: 'ANONYMOUS_NOT_SUPPORTED',
    });

    await expect(readStats(USER_ID)).resolves.toEqual({
      normal_packs: 5,
      version: 0,
      last_key: null,
    });
  });

  it('replays the remembered response for the remembered key', async () => {
    const replay = storedPack({ normalPacks: 4, goldenPacks: 1 });
    await seedLastMutation(USER_ID, rememberedOpen(replay));

    const response = await open(await mintToken(USER_ID));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(replay);
    await expect(readStats(USER_ID)).resolves.toEqual({
      normal_packs: 4,
      version: 0,
      last_key: IDEMPOTENCY_KEY,
    });
  });

  it('fails fast when the remembered response violates its operation contract', async () => {
    await seedLastMutation(
      USER_ID,
      rememberedOpen({ ...storedPack({ normalPacks: 4, goldenPacks: 0 }), cards: [] }),
    );

    const response = await open(await mintToken(USER_ID));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ success: false, reason: 'INTERNAL_ERROR' });
  });

  it.each([
    ['malformed JSON', '{'],
    [
      'an unknown operation',
      JSON.stringify({ key: IDEMPOTENCY_KEY, operation: 'draw', requestJson: '{}', response: {} }),
    ],
    ['a missing key', JSON.stringify({ operation: 'open', requestJson: '{}', response: {} })],
  ])('fails fast when the remembered mutation is %s', async (_label, raw) => {
    await seedLastMutation(USER_ID, raw);

    const response = await open(await mintToken(USER_ID));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ success: false, reason: 'INTERNAL_ERROR' });
    const stats = await env.DB.prepare(
      'SELECT normal_packs, version FROM user_stats WHERE user_id = ?',
    )
      .bind(USER_ID)
      .first();
    expect(stats).toEqual({ normal_packs: 4, version: 0 });
  });

  it("never replays another user's remembered mutation", async () => {
    await seedLastMutation(
      OTHER_USER_ID,
      rememberedOpen(storedPack({ normalPacks: 4, goldenPacks: 0 })),
    );
    await seedStats(USER_ID);

    const response = await open(await mintToken(USER_ID));
    expect(response.status).toBe(200);
    const pack = parseGachaOpenResponse(await response.json());
    expect(pack.remaining).toEqual({ normalPacks: 4, goldenPacks: 0 });
    await expect(readStats(USER_ID)).resolves.toEqual({
      normal_packs: 4,
      version: 1,
      last_key: IDEMPOTENCY_KEY,
    });
    await expect(readStats(OTHER_USER_ID)).resolves.toMatchObject({ version: 0 });
  });

  it('rejects reusing an open key for an exchange', async () => {
    await seedLastMutation(USER_ID, rememberedOpen(storedPack({ normalPacks: 4, goldenPacks: 0 })));

    const response = await exchange(await mintToken(USER_ID), IDEMPOTENCY_KEY);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ success: false, reason: 'CONFLICT' });
  });

  it('applies concurrent requests with the same key exactly once', async () => {
    await seedStats(USER_ID);
    const token = await mintToken(USER_ID);

    const [leftResponse, rightResponse] = await Promise.all([open(token), open(token)]);
    expect(leftResponse.status).toBe(200);
    expect(rightResponse.status).toBe(200);
    const [left, right] = await Promise.all([
      leftResponse.json().then(parseGachaOpenResponse),
      rightResponse.json().then(parseGachaOpenResponse),
    ]);
    expect(right).toEqual(left);
    await expect(readStats(USER_ID)).resolves.toEqual({
      normal_packs: 4,
      version: 1,
      last_key: IDEMPOTENCY_KEY,
    });
  });

  it('serializes concurrent requests with different keys through OCC', async () => {
    await seedStats(USER_ID);
    const token = await mintToken(USER_ID);

    const responses = await Promise.all([
      open(token, IDEMPOTENCY_KEY),
      open(token, SECOND_IDEMPOTENCY_KEY),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    await expect(readStats(USER_ID)).resolves.toMatchObject({ normal_packs: 3, version: 2 });
  });
});
