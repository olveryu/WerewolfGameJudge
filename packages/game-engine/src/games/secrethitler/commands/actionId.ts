import type { SecrethitlerPhaseKind, SecrethitlerState } from '../state/types';

/** A refused veto reopens the same government's hand for a new decision. */
export function secrethitlerActionId(state: SecrethitlerState): string {
  return formatSecrethitlerActionId(
    state.gameSequence,
    state.phase,
    state.history.governments.length,
  );
}

export function formatSecrethitlerActionId(
  gameSequence: number,
  phase: { readonly kind: SecrethitlerPhaseKind; readonly vetoRejected?: boolean },
  governmentCount: number,
): string {
  const resumed = phase.kind === 'legislativeChancellor' && phase.vetoRejected;
  return `${gameSequence}:${phase.kind}:${governmentCount}${resumed ? ':resumed' : ''}`;
}
