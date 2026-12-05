/**
 * Gacha feature routes.
 *
 * GET  /api/gacha/status       -- unopened normal/golden packs + shard balance
 * POST /api/gacha/open         -- open exactly one pack (pack off the balance + 5 cards + history)
 * POST /api/gacha/draw         -- retired ticket-era draw: replays a committed draw, otherwise 410
 * POST /api/gacha/daily-reward -- daily login reward: one normal pack
 * POST /api/gacha/exchange     -- exchange shards for a specific item
 *
 * Transactional: open/exchange commit ledger, history, and stats in one D1 batch; daily-reward
 * uses userStats.version OCC. Version conflicts retry up to MAX_GACHA_OCC_ATTEMPTS times.
 *
 * @throws Per-route error codes:
 * - POST /gacha/open -- 400 NO_STATS | 400 INSUFFICIENT_PACKS | 409 CONFLICT (OCC exhausted)
 * - POST /gacha/draw -- 409 CONFLICT | 410 GONE (no committed draw under that key)
 * - POST /gacha/daily-reward -- 409 CONFLICT
 * - POST /gacha/exchange -- 400 INVALID_ITEM | 400 NO_STATS | 400 INSUFFICIENT_SHARDS |
 *     400 ALREADY_OWNED | 409 CONFLICT
 *
 * @pre All routes require requireAuth middleware (Bearer token authentication)
 * @pre idempotencyKey uniquely identifies this operation; replays return cached response (24h TTL)
 */

import { secureRng } from '@game-judge/game-engine/platform/random';
import {
  DAILY_LOGIN_NORMAL_PACKS,
  type GachaCard,
  type GachaExchangeResponse,
  type GachaOpenResponse,
  openPack,
  parseGachaDailyRewardResponse,
  parseGachaExchangeResponse,
  parseGachaLegacyDrawResponse,
  parseGachaOpenResponse,
  parseGachaStatus,
  parseUnlockedRewardIds,
  REWARD_POOL_BY_ID,
  SHARD_COSTS,
} from '@game-judge/game-engine/product/rewards';
import { and, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';

import { createDb } from '../../db';
import type { AppEnv } from '../../env';
import { jsonBody } from '../../platform/http/jsonBody';
import { createLogger } from '../../platform/observability/logger';
import { parseCanonicalIsoTimestampMs } from '../../platform/time/canonicalIsoTimestamp';
import { userStats } from '../account/dbSchema';
import { requireAuth, requireNonAnonymous } from '../auth/tokenAuth';
import {
  commitGachaExchange,
  commitGachaOpen,
  type GachaCardHistoryEntry,
  readGachaReplay,
} from './mutationLedger';
import {
  dailyRewardSchema,
  gachaLegacyDrawSchema,
  gachaOpenSchema,
  shardExchangeSchema,
} from './schemas';

const log = createLogger('gacha');

/** Gacha system routes (packs / daily reward / exchange). */
export const gachaRoutes = new Hono<AppEnv>();

/**
 * Middleware chain for gacha mutations (open / daily reward / exchange):
 * authenticated non-anonymous principals only — guest accounts do not
 * accumulate growth or rewards (see `requireNonAnonymous`).
 */
const mutationAuth = [requireAuth, requireNonAnonymous] as const;

/** Minimum hours between daily reward claims (server-side cooldown guard) */
const DAILY_REWARD_COOLDOWN_HOURS = 20;

/** GET /api/gacha/status */
gachaRoutes.get('/gacha/status', requireAuth, async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.var.userId;

  const stats = await db
    .select({
      normalPacks: userStats.normalPacks,
      goldenPacks: userStats.goldenPacks,
      shards: userStats.shards,
      unlockedItems: userStats.unlockedItems,
    })
    .from(userStats)
    .where(eq(userStats.userId, userId))
    .get();

  if (!stats) {
    return c.json(
      parseGachaStatus({ normalPacks: 0, goldenPacks: 0, shards: 0, unlockedCount: 0 }),
    );
  }

  return c.json(
    parseGachaStatus({
      normalPacks: stats.normalPacks,
      goldenPacks: stats.goldenPacks,
      shards: stats.shards,
      unlockedCount: parseUnlockedRewardIds(stats.unlockedItems).length,
    }),
  );
});

/** Max OCC attempts for one gacha mutation. */
const MAX_GACHA_OCC_ATTEMPTS = 3;

/** POST /api/gacha/open -- open exactly one pack */
gachaRoutes.post('/gacha/open', ...mutationAuth, jsonBody(gachaOpenSchema), async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.var.userId;
  const { packType, idempotencyKey } = c.req.valid('json');
  const requestJson = JSON.stringify({ packType });
  log.info('open request', { userId, packType });

  const cached = await readGachaReplay(c.env.DB, {
    userId,
    key: idempotencyKey,
    operation: 'open',
    requestJson,
    decodeResponse: parseGachaOpenResponse,
  });
  if (cached.kind === 'conflict') {
    return c.json({ success: false, reason: 'CONFLICT' }, 409);
  }
  if (cached.kind === 'replay') {
    log.info('open idempotent hit', { userId, idempotencyKey });
    return c.json(cached.response);
  }

  for (let attempt = 0; attempt < MAX_GACHA_OCC_ATTEMPTS; attempt++) {
    const stats = await db
      .select({
        normalPacks: userStats.normalPacks,
        goldenPacks: userStats.goldenPacks,
        unlockedItems: userStats.unlockedItems,
        version: userStats.version,
      })
      .from(userStats)
      .where(eq(userStats.userId, userId))
      .get();

    if (!stats) {
      log.warn('no stats row', { userId });
      return c.json({ success: false, reason: 'NO_STATS' }, 400);
    }

    const available = packType === 'golden' ? stats.goldenPacks : stats.normalPacks;
    if (available < 1) {
      log.warn('insufficient packs', { userId, packType, available });
      return c.json({ success: false, reason: 'INSUFFICIENT_PACKS' }, 400);
    }

    const unlockedSet = new Set(parseUnlockedRewardIds(stats.unlockedItems));
    const dealt = openPack(packType, unlockedSet, secureRng);
    const now = new Date().toISOString();
    const cards: GachaCard[] = [];
    const historyEntries: GachaCardHistoryEntry[] = [];
    let totalShardsAwarded = 0;
    dealt.forEach((card, index) => {
      if (!card.isDuplicate) unlockedSet.add(card.reward.id);
      totalShardsAwarded += card.shardsAwarded;
      cards.push({
        rarity: card.rarity,
        rewardType: card.reward.type,
        rewardId: card.reward.id,
        isNew: !card.isDuplicate,
        isPityTriggered: card.isPityTriggered,
        isDuplicate: card.isDuplicate,
        shardsAwarded: card.shardsAwarded,
      });
      historyEntries.push({
        id: crypto.randomUUID(),
        rarity: card.rarity,
        rewardType: card.reward.type,
        rewardId: card.reward.id,
        pityCount: index,
        isPityTriggered: card.isPityTriggered ? 1 : 0,
        isDuplicate: card.isDuplicate ? 1 : 0,
        shardsAwarded: card.shardsAwarded,
        createdAt: now,
      });
    });

    const response: GachaOpenResponse = parseGachaOpenResponse({
      packId: idempotencyKey,
      packType,
      cards,
      totalShardsAwarded,
      remaining: {
        normalPacks: packType === 'normal' ? available - 1 : stats.normalPacks,
        goldenPacks: packType === 'golden' ? available - 1 : stats.goldenPacks,
      },
    });
    const committed = await commitGachaOpen(c.env.DB, {
      userId,
      requestJson,
      key: idempotencyKey,
      packType,
      expectedVersion: stats.version,
      unlockedItemsJson: JSON.stringify([...unlockedSet]),
      shardsAwarded: totalShardsAwarded,
      historyEntries,
      response,
      decodeResponse: parseGachaOpenResponse,
    });
    if (committed.kind === 'conflict') {
      return c.json({ success: false, reason: 'CONFLICT' }, 409);
    }
    if (committed.kind === 'miss') continue;

    log.info('open success', {
      userId,
      packType,
      packId: committed.response.packId,
      rarities: committed.response.cards.map((card) => card.rarity),
      floorRaised: committed.response.cards.some((card) => card.isPityTriggered),
      totalShardsAwarded: committed.response.totalShardsAwarded,
    });
    return c.json(committed.response);
  }

  log.error('OCC retries exhausted', { userId, packType });
  return c.json({ success: false, reason: 'CONFLICT' }, 409);
});

/**
 * POST /api/gacha/draw -- retired with draw tickets. Phase 1 replays a draw committed before the
 * pack migration so an old client's pending operation can settle; any other request is 410.
 */
gachaRoutes.post('/gacha/draw', ...mutationAuth, jsonBody(gachaLegacyDrawSchema), async (c) => {
  const userId = c.var.userId;
  const { drawType, count, idempotencyKey } = c.req.valid('json');
  const cached = await readGachaReplay(c.env.DB, {
    userId,
    key: idempotencyKey,
    operation: 'draw',
    requestJson: JSON.stringify({ drawType, count }),
    decodeResponse: parseGachaLegacyDrawResponse,
  });
  if (cached.kind === 'conflict') {
    return c.json({ success: false, reason: 'CONFLICT' }, 409);
  }
  if (cached.kind === 'replay') {
    log.info('legacy draw replayed', { userId, drawType, count, idempotencyKey });
    return c.json(cached.response);
  }
  log.warn('legacy draw after packs', { userId, drawType, count, idempotencyKey });
  return c.json({ success: false, reason: 'GONE' }, 410);
});

/** POST /api/gacha/daily-reward -- daily login reward: one normal pack */
gachaRoutes.post('/gacha/daily-reward', ...mutationAuth, jsonBody(dailyRewardSchema), async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.var.userId;

  for (let attempt = 0; attempt < MAX_GACHA_OCC_ATTEMPTS; attempt++) {
    const stats = await db
      .select({
        lastLoginRewardAt: userStats.lastLoginRewardAt,
        version: userStats.version,
      })
      .from(userStats)
      .where(eq(userStats.userId, userId))
      .get();

    // ── No stats row yet -> exactly one concurrent request creates and claims it ──
    if (!stats) {
      const claimedAt = new Date().toISOString();
      const inserted = await db
        .insert(userStats)
        .values({
          userId,
          normalPacks: DAILY_LOGIN_NORMAL_PACKS,
          lastLoginRewardAt: claimedAt,
          updatedAt: claimedAt,
        })
        .onConflictDoNothing()
        .returning({ userId: userStats.userId });

      if (inserted.length === 1) {
        log.info('daily reward claimed', { userId, normalPacksAdded: DAILY_LOGIN_NORMAL_PACKS });
        return c.json(
          parseGachaDailyRewardResponse({
            claimed: true,
            normalPacksAdded: DAILY_LOGIN_NORMAL_PACKS,
          }),
        );
      }
      if (inserted.length !== 0) {
        throw new Error(`[FAIL-FAST] Daily reward insert returned ${inserted.length} rows`);
      }
      continue;
    }

    // ── Server-side cooldown guard: reject if < 20h since last claim ──
    if (stats.lastLoginRewardAt !== null) {
      const lastClaimTime = parseCanonicalIsoTimestampMs(
        stats.lastLoginRewardAt,
        'user_stats.last_login_reward_at',
      );
      const hoursSinceLastClaim = (Date.now() - lastClaimTime) / (1000 * 60 * 60);
      if (hoursSinceLastClaim < DAILY_REWARD_COOLDOWN_HOURS) {
        return c.json(parseGachaDailyRewardResponse({ claimed: false, reason: 'cooldown' }));
      }
    }

    // ── OCC update: + one normal pack, set lastLoginRewardAt, bump version ──
    const updated = await db
      .update(userStats)
      .set({
        normalPacks: sql`${userStats.normalPacks} + ${DAILY_LOGIN_NORMAL_PACKS}`,
        lastLoginRewardAt: new Date().toISOString(),
        version: sql`${userStats.version} + 1`,
        updatedAt: sql`datetime('now')`,
      })
      .where(and(eq(userStats.userId, userId), eq(userStats.version, stats.version)))
      .returning({ version: userStats.version });

    if (updated.length === 0) {
      continue;
    }

    log.info('daily reward claimed', { userId, normalPacksAdded: DAILY_LOGIN_NORMAL_PACKS });
    return c.json(
      parseGachaDailyRewardResponse({ claimed: true, normalPacksAdded: DAILY_LOGIN_NORMAL_PACKS }),
    );
  }

  return c.json({ success: false, reason: 'CONFLICT' }, 409);
});

/** POST /api/gacha/exchange -- exchange shards for a specific item */
gachaRoutes.post('/gacha/exchange', ...mutationAuth, jsonBody(shardExchangeSchema), async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.var.userId;
  const { rewardId, idempotencyKey } = c.req.valid('json');
  const requestJson = JSON.stringify({ rewardId });
  log.info('exchange request', { userId, rewardId });

  const cached = await readGachaReplay(c.env.DB, {
    userId,
    key: idempotencyKey,
    operation: 'exchange',
    requestJson,
    decodeResponse: parseGachaExchangeResponse,
  });
  if (cached.kind === 'conflict') {
    return c.json({ success: false, reason: 'CONFLICT' }, 409);
  }
  if (cached.kind === 'replay') {
    log.info('exchange idempotent hit', { userId, idempotencyKey });
    return c.json(cached.response);
  }

  // 1. Validate the item exists in the reward pool
  const rewardItem = REWARD_POOL_BY_ID.get(rewardId);
  if (!rewardItem) {
    log.warn('invalid reward id', { userId, rewardId });
    return c.json({ success: false, reason: 'INVALID_ITEM' }, 400);
  }

  const cost = SHARD_COSTS[rewardItem.rarity];

  for (let attempt = 0; attempt < MAX_GACHA_OCC_ATTEMPTS; attempt++) {
    // 2. Read current stats
    const stats = await db
      .select({
        shards: userStats.shards,
        unlockedItems: userStats.unlockedItems,
        version: userStats.version,
      })
      .from(userStats)
      .where(eq(userStats.userId, userId))
      .get();

    if (!stats) {
      log.warn('no stats row', { userId });
      return c.json({ success: false, reason: 'NO_STATS' }, 400);
    }

    // 3. Check sufficient shards
    if (stats.shards < cost) {
      log.warn('insufficient shards', { userId, shards: stats.shards, cost });
      return c.json({ success: false, reason: 'INSUFFICIENT_SHARDS' }, 400);
    }

    // 4. Check not already owned
    const unlockedIds = parseUnlockedRewardIds(stats.unlockedItems);
    if (unlockedIds.includes(rewardId)) {
      log.warn('already owned', { userId, rewardId });
      return c.json({ success: false, reason: 'ALREADY_OWNED' }, 400);
    }

    const updatedItems = JSON.stringify([...unlockedIds, rewardId]);
    const response: GachaExchangeResponse = parseGachaExchangeResponse({
      rewardId,
      rewardType: rewardItem.type,
      rarity: rewardItem.rarity,
      cost,
      remainingShards: stats.shards - cost,
    });
    const committed = await commitGachaExchange(c.env.DB, {
      userId,
      requestJson,
      key: idempotencyKey,
      expectedVersion: stats.version,
      cost,
      unlockedItemsJson: updatedItems,
      response,
      decodeResponse: parseGachaExchangeResponse,
    });
    if (committed.kind === 'conflict') {
      return c.json({ success: false, reason: 'CONFLICT' }, 409);
    }
    if (committed.kind === 'miss') continue;

    log.info('exchange success', {
      userId,
      rewardId: committed.response.rewardId,
      cost: committed.response.cost,
      remainingShards: committed.response.remainingShards,
    });
    return c.json(committed.response);
  }

  log.error('OCC retries exhausted', { userId, rewardId });
  return c.json({ success: false, reason: 'CONFLICT' }, 409);
});
