/** Zod schemas for /api/gacha/* endpoints */

import { LEGACY_DRAW_MAX_COUNT } from '@game-judge/game-engine/product/rewards';
import { z } from 'zod';

/** POST /api/gacha/open — body: opens exactly one pack. */
export const gachaOpenSchema = z.strictObject({
  packType: z.enum(['normal', 'golden']),
  idempotencyKey: z.string().uuid(),
});

/** POST /api/gacha/draw — ticket-era body, kept only for replays (phase 1 of the retirement). */
export const gachaLegacyDrawSchema = z.strictObject({
  drawType: z.enum(['normal', 'golden']),
  count: z.number().int().min(1).max(LEGACY_DRAW_MAX_COUNT).default(1),
  idempotencyKey: z.string().uuid(),
});

/** POST /api/gacha/daily-reward — body */
export const dailyRewardSchema = z.strictObject({});

/** POST /api/gacha/exchange — body */
export const shardExchangeSchema = z.strictObject({
  rewardId: z.string().min(1),
  idempotencyKey: z.string().uuid(),
});
