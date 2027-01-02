/** Worker-side execution for Drawbluff effects: game-completed growth settlement. */

import {
  DRAWBLUFF_REASONS,
  DRAWBLUFF_WORD_CHOICE_COUNT,
  drawbluffCompletionPayloadSchema,
  type DrawbluffEffect,
  type DrawbluffInternalCommand,
  type DrawbluffState,
  isBotOccupant,
} from '@game-judge/game-engine/games/drawbluff/public';
import { z } from 'zod';

import {
  gameCompletionPayloadSchema,
  publishGameRewards,
} from '../../features/account/settleGameRewards';
import { dispatchEffectCommand } from '../../platform/gameModules/effectDispatch';
import { createSettleDueHandler } from '../../platform/gameModules/settleDue';
import type { WorkerEffectDelivery } from '../../platform/gameModules/workerModule';
import { createLogger } from '../../platform/observability/logger';
import { replayKey } from '../../platform/room/mediaReplay';
import { drawbluffStatsSettlement } from './publicUserStats';
import {
  dealDrawbluffWords,
  DrawbluffWordInventoryExhaustedError,
  recordDrawbluffWordSeen,
} from './wordDeal';

const logger = createLogger('drawbluff-word-deal');

const gameCompletedEffectSchema = z.strictObject({
  type: z.literal('drawbluff.game.completed'),
  payload: z.union([gameCompletionPayloadSchema, drawbluffCompletionPayloadSchema]),
});

export const drawbluffEffectSchema: z.ZodType<DrawbluffEffect> = z.union([
  z.strictObject({
    type: z.literal('drawbluff.settle.due'),
    payload: z.strictObject({
      gameSequence: z.int().positive(),
      phase: z.enum(['wordSelect', 'drawing', 'writing', 'voting']),
      stepIndex: z.int().nonnegative(),
      round: z.int().positive(),
      deadlineAt: z.int().nonnegative(),
    }),
  }),
  z.strictObject({
    type: z.literal('drawbluff.drawing.discard'),
    payload: z.strictObject({ objectKey: z.string().min(1) }),
  }),
  z.strictObject({
    type: z.literal('drawbluff.words.deal'),
    payload: z.strictObject({ gameSequence: z.int().nonnegative(), round: z.int().positive() }),
  }),
  z.strictObject({
    type: z.literal('drawbluff.word.recordSeen'),
    payload: z.strictObject({
      gameSequence: z.int().nonnegative(),
      round: z.int().positive(),
      pictureIndex: z.int().nonnegative(),
      word: z.string().min(1),
      participantUserIds: z.array(z.string().min(1)).readonly(),
    }),
  }),
  gameCompletedEffectSchema,
]);

const handleSettle = createSettleDueHandler<
  DrawbluffState,
  Extract<DrawbluffEffect, { type: 'drawbluff.settle.due' }>['payload'],
  DrawbluffInternalCommand
>({
  namespace: 'drawbluff:settle',
  label: 'Drawbluff settle',
  command: { type: 'drawbluff.phase.settleExpired' },
  supersededReasons: [DRAWBLUFF_REASONS.phase],
  isCurrent: ({ gameSequence, match }, pin) =>
    gameSequence === pin.gameSequence &&
    match?.stage === pin.phase &&
    match.round === pin.round &&
    match.pictureIndex === pin.stepIndex &&
    match.deadlineAt === pin.deadlineAt,
});

/**
 * Deliver one validated Drawbluff effect. Exactly-once for the
 * completion effect is enforced in three layers: the engine emits it
 * at most once per game (xpSettled), the effect outbox dedupes on the
 * business key, and settleGameRewards is idempotent on the settlement
 * id.
 */
export async function handleDrawbluffEffect(
  effect: DrawbluffEffect,
  context: WorkerEffectDelivery<DrawbluffState, DrawbluffInternalCommand>,
): Promise<void> {
  switch (effect.type) {
    case 'drawbluff.settle.due':
      if (context.state === null) return;
      return handleSettle(effect, context);
    case 'drawbluff.drawing.discard': {
      const { objectKey } = effect.payload;
      if (!objectKey.startsWith(`drawbluff/${context.roomIdentity.creationId}/`))
        throw new Error('Invalid superseded Drawbluff drawing');
      // Without the retired room's reference graph only the bucket lifecycle may reclaim the PNG.
      if (context.state === null) return;
      const { match } = context.state;
      if (
        match?.artworks.some((entry) => entry.media?.objectKey === objectKey) ||
        match?.history.some((picture) => picture.artwork.media?.objectKey === objectKey)
      )
        throw new Error('Invalid superseded Drawbluff drawing');
      await context.bindings.GAME_MEDIA.delete([objectKey, replayKey(objectKey)]);
      return;
    }
    case 'drawbluff.words.deal': {
      if (context.state === null) return;
      const { state } = context;
      const match = state.match;
      if (
        match === null ||
        state.gameSequence !== effect.payload.gameSequence ||
        match.round !== effect.payload.round ||
        match.stage !== 'waitingWords'
      )
        return;
      const participantUserIds = Object.values(state.roster).flatMap((occupant) =>
        occupant == null || isBotOccupant(occupant) ? [] : [occupant.userId],
      );
      let prompts: readonly string[];
      try {
        prompts = await dealDrawbluffWords({
          db: context.bindings.DB,
          participantUserIds,
          usedWords: [
            ...match.history.map((picture) => picture.artwork.prompt),
            ...match.skippedPrompts,
          ],
          count: match.seats.length * DRAWBLUFF_WORD_CHOICE_COUNT,
          includesAdultWords: state.config.includesAdultWords,
        });
      } catch (error) {
        if (!(error instanceof DrawbluffWordInventoryExhaustedError)) throw error;
        logger.error('word inventory exhausted', {
          error,
          pool: 'drawbluff',
          roomCode: state.roomCode,
          gameSequence: effect.payload.gameSequence,
          round: effect.payload.round,
          requestedCount: error.count,
          drawnCount: error.drawnCount,
          poolSize: error.poolSize,
        });
        await dispatchEffectCommand(
          context,
          {
            type: 'drawbluff.words.failed',
            gameSequence: effect.payload.gameSequence,
            round: effect.payload.round,
            reason: 'inventory',
          },
          {
            namespace: 'drawbluff:words-failed',
            supersededReasons: [DRAWBLUFF_REASONS.stale, DRAWBLUFF_REASONS.phase],
            label: 'Drawbluff word inventory exhausted',
          },
        );
        return;
      }
      await dispatchEffectCommand(
        context,
        {
          type: 'drawbluff.words.dealt',
          gameSequence: effect.payload.gameSequence,
          round: effect.payload.round,
          prompts,
        },
        {
          namespace: 'drawbluff:words-deal',
          supersededReasons: [DRAWBLUFF_REASONS.stale, DRAWBLUFF_REASONS.phase],
          label: 'Drawbluff words-deal',
        },
      );
      return;
    }
    case 'drawbluff.game.completed':
      await publishGameRewards(
        { ...effect.payload, kind: 'completion', gameType: 'drawbluff' },
        context,
        'stats' in effect.payload ? drawbluffStatsSettlement(effect.payload.stats) : undefined,
      );
      return;
    case 'drawbluff.word.recordSeen':
      await recordDrawbluffWordSeen({
        db: context.bindings.DB,
        word: effect.payload.word,
        participantUserIds: effect.payload.participantUserIds,
      });
      return;
  }
}
