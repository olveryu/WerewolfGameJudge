import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { z } from 'zod';

import { createLogger } from '../observability/logger';
import { drawPromptWords } from '../wordSupply/wordPool';
import { dispatchEffectCommand } from './effectDispatch';
import type { WorkerEffectContext } from './workerModule';

const logger = createLogger('relay-word-deal');
const roundId = z.string().min(1);

export const relayDealPayload = z.strictObject({
  roundId,
  wordSource: z.enum(['normal', 'absurd']),
  includesAdultWords: z.boolean(),
  count: z.int().positive(),
  participantUserIds: z.array(z.string().min(1)).readonly(),
});

export function relayWordCommands<Game extends string>(game: Game) {
  return [
    z.strictObject({
      type: z.literal(`${game}.words.dealt` as const),
      roundId,
      words: z.array(z.string().min(1)).min(1).readonly(),
    }),
    z.strictObject({ type: z.literal(`${game}.words.failed` as const), roundId }),
  ] as const;
}

export async function handleRelayWordDeal<
  State extends BaseGameState<string> & { readonly phase: string; readonly roundId: string | null },
  Command,
>(
  payload: z.output<typeof relayDealPayload>,
  context: WorkerEffectContext<State, Command>,
  options: {
    readonly dealt: (words: readonly string[]) => Command;
    readonly failed: Command;
    readonly supersededReason: string;
  },
): Promise<void> {
  const { state } = context;
  if (state.phase !== 'dealing' || state.roundId !== payload.roundId) return;
  const pool = payload.wordSource === 'normal' ? 'drawguess' : 'drawbluff';
  const result = await drawPromptWords({
    db: context.bindings.DB,
    pool,
    participantUserIds: payload.participantUserIds,
    includesAdultWords: payload.includesAdultWords,
    count: payload.count,
    usedWords: [],
  });
  const words = result.kind === 'drawn' ? result.picks.map(({ item }) => item.word) : [];
  const complete = words.length === payload.count;
  if (!complete) {
    logger.error('word inventory exhausted', {
      pool,
      roomCode: state.roomCode,
      roundId: payload.roundId,
      requestedCount: payload.count,
      drawnCount: words.length,
    });
  }
  await dispatchEffectCommand(context, complete ? options.dealt(words) : options.failed, {
    namespace: `${state.gameType}:words-deal`,
    label: `${state.gameType} word deal`,
    supersededReasons: [options.supersededReason],
  });
}
