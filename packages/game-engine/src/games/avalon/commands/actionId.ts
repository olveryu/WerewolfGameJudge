import type { AvalonState } from '../state/types';

/** Each settled proposal (including automatic approval) advances the table, not each ballot. */
export function avalonActionId(state: AvalonState): string {
  const proposals = state.roundHistory.reduce((total, round) => total + round.proposals.length, 0);
  return `${state.gameSequence}:${state.phase.kind}:${proposals}`;
}
