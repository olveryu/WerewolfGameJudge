/** Gacha idempotency replay ownership and persisted-payload tests. */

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

async function storeRawReplay(input: {
  userId: string;
  response: string;
  operation?: 'open' | 'exchange';
  isApplied?: 0 | 1;
}): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO idempotency_keys (
       key, user_id, claim_id, operation, is_applied, response, created_at, request_json
     ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?)`,
  )
    .bind(
      IDEMPOTENCY_KEY,
      input.userId,
      crypto.randomUUID(),
      input.operation ?? 'open',
      input.isApplied ?? 1,
      input.response,
      input.operation === 'exchange'
        ? JSON.stringify({ rewardId: 'avenger' })
        : JSON.stringify({ packType: 'normal' }),
    )
    .run();
}

function storeReplay(userId: string, response: unknown): Promise<void> {
  return storeRawReplay({ userId, response: JSON.stringify(response) });
}

function avenger() {
  const reward = REWARD_POOL_BY_ID.get('avenger');
  if (reward === undefined) throw new Error('Expected avenger reward fixture');
  return reward;
}

/** A committed open response as the ledger stores it: five copies of one card. */
function storedPack(
  reward: ReturnType<typeof avenger>,
  remaining: { normalPacks: number; goldenPacks: number },
) {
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

async function seedStats(userId: string, normalPacks: number = 5): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO user_stats (user_id, normal_packs, updated_at)
     VALUES (?, ?, datetime('now'))`,
  )
    .bind(userId, normalPacks)
    .run();
}

async function readMutationCounts(userId: string): Promise<{
  normal_packs: number;
  version: number;
  history_count: number;
  ledger_count: number;
}> {
  const row = await env.DB.prepare(
    `SELECT
       stats.normal_packs,
       stats.version,
       (SELECT COUNT(*) FROM draw_history WHERE user_id = ?1) AS history_count,
       (SELECT COUNT(*) FROM idempotency_keys WHERE user_id = ?1 AND is_applied = 1)
         AS ledger_count
     FROM user_stats AS stats
     WHERE stats.user_id = ?1`,
  )
    .bind(userId)
    .first<{
      normal_packs: number;
      version: number;
      history_count: number;
      ledger_count: number;
    }>();
  if (row === null) throw new Error(`Expected stats for ${userId}`);
  return row;
}

beforeEach(async () => {
  await env.DB.exec('DELETE FROM idempotency_keys;');
  await env.DB.exec('DELETE FROM user_stats;');
  await env.DB.exec('DELETE FROM users;');
  await env.DB.prepare(
    `INSERT INTO users (id, is_anonymous, created_at, updated_at)
     VALUES (?, 0, datetime('now'), datetime('now')), (?, 0, datetime('now'), datetime('now'))`,
  )
    .bind(USER_ID, OTHER_USER_ID)
    .run();
});

describe('gacha idempotency replay', () => {
  it('rejects changed open parameters without another debit', async () => {
    await seedStats(USER_ID);
    const token = await mintToken(USER_ID);
    expect((await open(token)).status).toBe(200);
    expect((await open(token, IDEMPOTENCY_KEY, 'golden')).status).toBe(409);
    await expect(readMutationCounts(USER_ID)).resolves.toEqual({
      normal_packs: 4,
      version: 1,
      history_count: PACK_SIZE,
      ledger_count: 1,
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

    await expect(readMutationCounts(USER_ID)).resolves.toEqual({
      normal_packs: 5,
      version: 0,
      history_count: 0,
      ledger_count: 0,
    });
  });

  it('retains legacy receipts but refuses unverifiable parameter replay', async () => {
    await storeReplay(USER_ID, {});
    await env.DB.prepare('UPDATE idempotency_keys SET request_json = NULL WHERE key = ?')
      .bind(IDEMPOTENCY_KEY)
      .run();
    expect((await open(await mintToken(USER_ID))).status).toBe(409);
  });
  it('returns a schema-validated replay owned by the authenticated user', async () => {
    const reward = REWARD_POOL_BY_ID.get('avenger');
    if (reward === undefined) throw new Error('Expected avenger reward fixture');
    const replay = storedPack(reward, { normalPacks: 4, goldenPacks: 1 });
    await storeReplay(USER_ID, replay);

    const response = await open(await mintToken(USER_ID));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(replay);
  });

  it('fails fast when persisted replay JSON violates its operation schema', async () => {
    await storeReplay(USER_ID, {
      ...storedPack(avenger(), { normalPacks: 4, goldenPacks: 0 }),
      cards: [],
    });

    const response = await open(await mintToken(USER_ID));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      reason: 'INTERNAL_ERROR',
    });
  });

  it('classifies malformed persisted JSON as a server invariant failure', async () => {
    await storeRawReplay({ userId: USER_ID, response: '{' });

    const response = await open(await mintToken(USER_ID));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      reason: 'INTERNAL_ERROR',
    });
  });

  it('fails fast when a non-applied ledger row becomes externally visible', async () => {
    await storeRawReplay({ userId: USER_ID, response: '{}', isApplied: 0 });

    const response = await open(await mintToken(USER_ID));
    expect(response.status).toBe(500);
  });

  it('does not replay another user idempotency record', async () => {
    await storeReplay(OTHER_USER_ID, { leaked: true });
    await seedStats(USER_ID);

    const response = await open(await mintToken(USER_ID));
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      success: false,
      reason: 'CONFLICT',
    });

    await expect(readMutationCounts(USER_ID)).resolves.toEqual({
      normal_packs: 5,
      version: 0,
      history_count: 0,
      ledger_count: 0,
    });
  });

  it('rejects reusing an open key for a different operation', async () => {
    const reward = REWARD_POOL_BY_ID.get('avenger');
    if (reward === undefined) throw new Error('Expected avenger reward fixture');
    await storeReplay(USER_ID, storedPack(reward, { normalPacks: 4, goldenPacks: 0 }));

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
    await expect(readMutationCounts(USER_ID)).resolves.toEqual({
      normal_packs: 4,
      version: 1,
      history_count: PACK_SIZE,
      ledger_count: 1,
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
    await expect(readMutationCounts(USER_ID)).resolves.toEqual({
      normal_packs: 3,
      version: 2,
      history_count: 2 * PACK_SIZE,
      ledger_count: 2,
    });
  });
});
