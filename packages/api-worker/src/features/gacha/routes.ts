/**
 * Gacha feature routes.
 *
 * GET  /api/gacha/status       -- unopened normal/golden packs + shard balance
 * POST /api/gacha/open         -- open exactly one pack (pack off the balance + 5 cards)
 * POST /api/gacha/daily-reward -- daily login reward: one normal pack
 * POST /api/gacha/exchange     -- exchange shards for a specific item
 *
 * Transactional: open/exchange are one conditional user_stats update through `runGachaMutation`
 * (the row remembers the latest mutation for replay); daily-reward uses userStats.version OCC.
 * Version conflicts retry up to MAX_GACHA_OCC_ATTEMPTS times.
 *
 * @throws Per-route error codes:
 * - POST /gacha/open -- 400 NO_STATS | 400 INSUFFICIENT_PACKS | 409 CONFLICT (key reused with
 *     other fields, or OCC exhausted)
 * - POST /gacha/daily-reward -- 409 CONFLICT
 * - POST /gacha/exchange -- 400 INVALID_ITEM | 400 NO_STATS | 400 INSUFFICIENT_SHARDS |
 *     400 ALREADY_OWNED | 409 CONFLICT
 *
 * @pre All routes require requireAuth middleware (Bearer <redacted> authentication)
 * @pre idempotencyKey identifies one operation; resending the user's latest key replays its response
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
  type GachaMutationOutcome,
  MAX_GACHA_OCC_ATTEMPTS,
  runGachaMutation,
} from './gachaMutation';
import { dailyRewardSchema, gachaOpenSchema, shardExchangeSchema } from './schemas';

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
const DAILY_REWARD_COOLDOWN_MS = 20 * 60 * 60 * 1000;

function dailyWaitMs(lastClaim: string | null): number {
  if (lastClaim === null) return 0;
  const claimedAt = parseCanonicalIsoTimestampMs(lastClaim, 'user_stats.last_login_reward_at');
  return Math.max(0, claimedAt + DAILY_REWARD_COOLDOWN_MS - Date.now());
}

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
      lastLoginRewardAt: userStats.lastLoginRewardAt,
    })
    .from(userStats)
    .where(eq(userStats.userId, userId))
    .get();

  const status = parseGachaStatus({
    normalPacks: stats?.normalPacks ?? 0,
    goldenPacks: stats?.goldenPacks ?? 0,
    shards: stats?.shards ?? 0,
    unlockedCount: stats ? parseUnlockedRewardIds(stats.unlockedItems).length : 0,
  });
  c.header('Cache-Control', 'private, no-store');
  if (c.req.query('sync') !== '1') return c.json(status);
  const waitMs = dailyWaitMs(stats?.lastLoginRewardAt ?? null);
  return c.json({ status, waitMs });
});

type GachaFailure = Exclude<GachaMutationOutcome<unknown>, { kind: 'committed' | 'replay' }>;

/** HTTP body and status for a gacha mutation that neither committed nor replayed. */
function gachaFailureBody(outcome: GachaFailure) {
  switch (outcome.kind) {
    case 'rejected':
      return { body: { success: false, reason: outcome.reason }, status: 400 } as const;
    case 'conflict':
    case 'exhausted':
      return { body: { success: false, reason: 'CONFLICT' }, status: 409 } as const;
  }
}

/** POST /api/gacha/open -- open exactly one pack */
gachaRoutes.post('/gacha/open', ...mutationAuth, jsonBody(gachaOpenSchema), async (c) => {
  const userId = c.var.userId;
  const { packType, idempotencyKey } = c.req.valid('json');
  log.info('open request', { userId, packType, key: idempotencyKey });

  const outcome = await runGachaMutation(createDb(c.env.DB), {
    userId,
    key: idempotencyKey,
    operation: 'open',
    requestJson: JSON.stringify({ packType }),
    decodeResponse: parseGachaOpenResponse,
    plan: (stats) => {
      const available = packType === 'golden' ? stats.goldenPacks : stats.normalPacks;
      if (available < 1) {
        log.warn('insufficient packs', { userId, packType, available });
        return { kind: 'rejected', reason: 'INSUFFICIENT_PACKS' };
      }
      const unlockedSet = new Set(parseUnlockedRewardIds(stats.unlockedItems));
      const cards: GachaCard[] = [];
      let totalShardsAwarded = 0;
      for (const card of openPack(packType, unlockedSet, secureRng)) {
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
      }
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
      return {
        kind: 'apply',
        delta: {
          normalPacks: packType === 'normal' ? -1 : 0,
          goldenPacks: packType === 'golden' ? -1 : 0,
          shards: totalShardsAwarded,
          unlockedItems: JSON.stringify([...unlockedSet]),
        },
        response,
      };
    },
  });

  if (outcome.kind === 'replay') return c.json(outcome.response);
  if (outcome.kind === 'committed') {
    const { response } = outcome;
    log.info('open success', {
      userId,
      key: idempotencyKey,
      packType,
      packId: response.packId,
      rarities: response.cards.map((card) => card.rarity),
      rewardIds: response.cards.map((card) => card.rewardId),
      floorRaised: response.cards.some((card) => card.isPityTriggered),
      totalShardsAwarded: response.totalShardsAwarded,
      versionBefore: outcome.versionBefore,
      previousKey: outcome.previousKey,
    });
    return c.json(response);
  }
  if (outcome.kind === 'rejected' && outcome.reason === 'NO_STATS') {
    log.warn('no stats row', { userId });
  }
  const failure = gachaFailureBody(outcome);
  return c.json(failure.body, failure.status);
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
    if (dailyWaitMs(stats.lastLoginRewardAt) > 0) {
      return c.json(parseGachaDailyRewardResponse({ claimed: false, reason: 'cooldown' }));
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
  const userId = c.var.userId;
  const { rewardId, idempotencyKey } = c.req.valid('json');
  log.info('exchange request', { userId, rewardId, key: idempotencyKey });

  const rewardItem = REWARD_POOL_BY_ID.get(rewardId);
  if (!rewardItem) {
    log.warn('invalid reward id', { userId, rewardId });
    return c.json({ success: false, reason: 'INVALID_ITEM' }, 400);
  }
  const cost = SHARD_COSTS[rewardItem.rarity];

  const outcome = await runGachaMutation(createDb(c.env.DB), {
    userId,
    key: idempotencyKey,
    operation: 'exchange',
    requestJson: JSON.stringify({ rewardId }),
    decodeResponse: parseGachaExchangeResponse,
    plan: (stats) => {
      if (stats.shards < cost) {
        log.warn('insufficient shards', { userId, shards: stats.shards, cost });
        return { kind: 'rejected', reason: 'INSUFFICIENT_SHARDS' };
      }
      const unlockedIds = parseUnlockedRewardIds(stats.unlockedItems);
      if (unlockedIds.includes(rewardId)) {
        log.warn('already owned', { userId, rewardId });
        return { kind: 'rejected', reason: 'ALREADY_OWNED' };
      }
      const response: GachaExchangeResponse = parseGachaExchangeResponse({
        rewardId,
        rewardType: rewardItem.type,
        rarity: rewardItem.rarity,
        cost,
        remainingShards: stats.shards - cost,
      });
      return {
        kind: 'apply',
        delta: {
          normalPacks: 0,
          goldenPacks: 0,
          shards: -cost,
          unlockedItems: JSON.stringify([...unlockedIds, rewardId]),
        },
        response,
      };
    },
  });

  if (outcome.kind === 'replay') return c.json(outcome.response);
  if (outcome.kind === 'committed') {
    const { response } = outcome;
    log.info('exchange success', {
      userId,
      key: idempotencyKey,
      rewardId: response.rewardId,
      cost: response.cost,
      remainingShards: response.remainingShards,
      versionBefore: outcome.versionBefore,
      previousKey: outcome.previousKey,
    });
    return c.json(response);
  }
  if (outcome.kind === 'rejected' && outcome.reason === 'NO_STATS') {
    log.warn('no stats row', { userId });
  }
  const failure = gachaFailureBody(outcome);
  return c.json(failure.body, failure.status);
});
