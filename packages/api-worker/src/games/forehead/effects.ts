/** Worker-side execution for Forehead effects: game-completed settlement. */

import {
  foreheadCompletionPayloadSchema,
  type ForeheadEffect,
  type ForeheadInternalCommand,
  type ForeheadState,
} from '@game-judge/game-engine/games/forehead/public';
import { z } from 'zod';

import { publishGameRewards } from '../../features/account/settleGameRewards';
import type { WorkerEffectDelivery } from '../../platform/gameModules/workerModule';
import { foreheadStatsSettlement } from './publicUserStats';

/** Only the complete v2 fact is accepted: this game never wrote the older reward-only payload. */
export const foreheadEffectSchema: z.ZodType<ForeheadEffect> = z.strictObject({
  type: z.literal('forehead.game.completed'),
  payload: foreheadCompletionPayloadSchema,
});

/**
 * Deliver one validated completion. Exactly-once is enforced in three layers: the engine emits
 * the effect on the one-way step into `ended`, the effect outbox dedupes on the business key,
 * and the settlement is idempotent on its id.
 */
export async function handleForeheadEffect(
  effect: ForeheadEffect,
  context: WorkerEffectDelivery<ForeheadState, ForeheadInternalCommand>,
): Promise<void> {
  await publishGameRewards(
    { ...effect.payload, kind: 'completion', gameType: 'forehead' },
    context,
    foreheadStatsSettlement(effect.payload.stats),
  );
}
