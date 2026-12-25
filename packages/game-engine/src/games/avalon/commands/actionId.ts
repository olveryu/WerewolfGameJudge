import type { AvalonPhaseKind } from '../state/types';

interface ActionScope {
  readonly gameSequence: number;
  readonly phase: AvalonPhaseKind | { readonly kind: AvalonPhaseKind };
  readonly roundHistory: readonly { readonly proposals: readonly unknown[] }[];
}

/** Each settled proposal (including automatic approval) advances the table, not each ballot. */
export function avalonActionId(state: ActionScope): string {
  const phase = typeof state.phase === 'string' ? state.phase : state.phase.kind;
  const proposals = state.roundHistory.reduce((total, round) => total + round.proposals.length, 0);
  return `${state.gameSequence}:${phase}:${proposals}`;
}
