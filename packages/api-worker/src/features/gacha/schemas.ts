/** Zod schemas for /api/gacha/* endpoints */

import { z } from 'zod';

/** POST /api/gacha/open — body: opens exactly one pack. */
export const gachaOpenSchema = z.strictObject({
  packType: z.enum(['normal', 'golden']),
  idempotencyKey: z.string().uuid(),
});

/** POST /api/gacha/daily-reward — body */
export const dailyRewardSchema = z.strictObject({});

/** POST /api/gacha/exchange — body */
export const shardExchangeSchema = z.strictObject({
  rewardId: z.string().min(1),
  idempotencyKey: z.string().uuid(),
});
