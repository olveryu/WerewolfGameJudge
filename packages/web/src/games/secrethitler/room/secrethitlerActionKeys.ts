import type {
  SecrethitlerView,
  SecrethitlerVote,
} from '@game-judge/game-engine/games/secrethitler/public';

export function secrethitlerActionScope(state: SecrethitlerView, seat: number | null): string {
  const { phase } = state;
  const step =
    phase.kind === 'night'
      ? state.model.step?.stepId
      : phase.kind === 'election' && phase.preselectedChancellorSeat !== null
        ? 'final'
        : '';
  return `${state.actionId}:${step}:${seat}`;
}

/**
 * The `actionKey`s Secret Hitler's own room keys submit with, so the room's single-flight
 * submission can tell which key started a command and draw that key busy (`commandSubmitKey`,
 * keyPress.ts).
 */
export const SECRETHITLER_ACTION_KEYS = {
  nominate: 'secrethitler-nominate',
  vote: (vote: SecrethitlerVote) => `secrethitler-vote-${vote}`,
  policyCard: (action: 'discard' | 'enact', index: number) =>
    `secrethitler-policy-${action}-${index}`,
  vetoRequest: 'secrethitler-veto-request',
  vetoRespond: (approve: boolean) => `secrethitler-veto-${approve ? 'approve' : 'reject'}`,
  acknowledgePolicyPeek: 'secrethitler-acknowledge-policy-peek',
  acknowledgeInvestigation: 'secrethitler-acknowledge-investigation',
  /** The president's targeted power, confirmed in the action zone. */
  presidentPower: (power: 'investigate' | 'specialElection' | 'execute') =>
    `secrethitler-power-${power}`,
  retrySettle: 'secrethitler-retry-settle',
} as const;
