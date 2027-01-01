import { buildSettleDueEffect } from '../phaseDeadline';
import { relayDeadline } from './clock';
import type { RelayRoundSlice } from './types';

/** Pin the opening deadline to the new round or leg, never the preceding deal or transition. */
export function openRelayStage<TGame extends string>(
  state: {
    readonly gameType: TGame;
    readonly phaseRevision: number;
    readonly config: { readonly stageLimitSeconds: number | null };
  },
  roundId: string,
  stepIndex: number,
  nowMs: number,
) {
  const deadlineAt = relayDeadline(nowMs, state.config.stageLimitSeconds);
  const effects =
    deadlineAt === null
      ? []
      : [
          buildSettleDueEffect(state.gameType, {
            roundId,
            phaseRevision: state.phaseRevision + 1,
            stepIndex,
            deadlineAt,
          }),
        ];
  return { deadlineAt, effects };
}

/** On handoff only, fill missing slots using the same rotation as task assignment. */
export function finishRelayStage<TEntry>(
  state: Pick<
    RelayRoundSlice<TEntry>,
    'chains' | 'stepIndex' | 'stepOffsets' | 'seatOrder' | 'deadlineAt'
  > & {
    readonly config: { readonly stageLimitSeconds: number | null };
  },
  timeout: (id: string, authorSeat: number, deadlineAt: number) => TEntry,
) {
  const { chains, stepIndex, stepOffsets, seatOrder, deadlineAt } = state;
  return chains.map((chain, index) => {
    if (chain.entries[stepIndex] !== undefined) return chain;
    const offset = stepOffsets[stepIndex];
    if (offset === undefined || deadlineAt === null || state.config.stageLimitSeconds === null) {
      throw new Error('Cannot close incomplete relay stage without a time limit');
    }
    const authorSeat = seatOrder[(index + offset) % seatOrder.length];
    if (authorSeat === undefined) throw new Error('Missing relay timeout author');
    const entry = timeout(`timeout:${chain.id}:${stepIndex}`, authorSeat, deadlineAt);
    return { ...chain, entries: [...chain.entries, entry] };
  });
}
