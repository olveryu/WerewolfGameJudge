/** Zod schemas for /api/gacha/* endpoints */

import { z } from 'zod';

/** POST /api/gacha/draw — body */
export const gachaDrawSchema = z.strictObject({
  drawType: z.enum(['normal', 'golden']),
  /**
   * Still up to 10 in phase 1: old clients' ten-draws and their 24h replays are served (and
   * logged as `legacy multi-draw count`). Phase 2 tightens this to `MAX_MULTI_DRAW` once that log
   * has stayed empty for 24h after the deploy (gacha five-pull plan §1.4).
   */
  count: z.number().int().min(1).max(10).default(1),
  idempotencyKey: z.string().uuid(),
});

/** POST /api/gacha/daily-reward — body */
export const dailyRewardSchema = z.strictObject({});

/** POST /api/gacha/exchange — body */
export const shardExchangeSchema = z.strictObject({
  rewardId: z.string().min(1),
  idempotencyKey: z.string().uuid(),
});
