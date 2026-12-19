import type { SecrethitlerState } from '../state/types';

/** A refused veto reopens the same government's hand for a new decision. */
export function secrethitlerActionId(state: SecrethitlerState): string {
  const resumed = state.phase.kind === 'legislativeChancellor' && state.phase.vetoRejected;
  return `${state.gameSequence}:${state.phase.kind}:${state.history.governments.length}${resumed ? ':resumed' : ''}`;
}
