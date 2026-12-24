import type { GameState } from '../domain/protocol/types';

export type SheriffAction =
  | { readonly type: 'werewolf.sheriff.register' }
  | { readonly type: 'werewolf.sheriff.cancelRegistration' }
  | { readonly type: 'werewolf.sheriff.withdraw' }
  | { readonly type: 'werewolf.sheriff.vote'; readonly targetSeat: number | null }
  | { readonly type: 'werewolf.sheriff.advance' }
  | { readonly type: 'werewolf.sheriff.endBySelfDestruct' };

export type SheriffCommand = SheriffAction & { readonly decisionId: string };

/** Ballot changes never reopen a decision. */
export function sheriffDecisionId(
  state: Pick<GameState, 'gameSequence' | 'sheriffElection'>,
): string {
  const election = state.sheriffElection;
  if (!election) throw new Error('[FAIL-FAST] Sheriff action without an election');
  return `${state.gameSequence}:sheriff:${election.decisionSerial}`;
}

/** Pin the action to the state that offered it, before submission or replay. */
export function sheriffCommand<T extends SheriffAction>(
  state: Pick<GameState, 'gameSequence' | 'sheriffElection'>,
  action: T,
): T & { readonly decisionId: string } {
  return { ...action, decisionId: sheriffDecisionId(state) };
}
