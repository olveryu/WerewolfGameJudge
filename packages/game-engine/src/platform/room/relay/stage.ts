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

/** A handoff requires a receipt or explicit skip for every chain. */
export function finishRelayStage<TEntry>(
  state: Pick<RelayRoundSlice<TEntry>, 'chains' | 'stepIndex'>,
) {
  if (state.chains.some((chain) => chain.entries[state.stepIndex] === undefined))
    throw new Error('Cannot close incomplete relay stage');
  return state.chains;
}
