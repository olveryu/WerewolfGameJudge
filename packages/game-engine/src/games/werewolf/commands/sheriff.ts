import type { GameState, SheriffElectionState } from '../domain/protocol/types';

export type SheriffAction =
  | { readonly type: 'werewolf.sheriff.register' }
  | { readonly type: 'werewolf.sheriff.cancelRegistration' }
  | { readonly type: 'werewolf.sheriff.withdraw' }
  | { readonly type: 'werewolf.sheriff.vote'; readonly targetSeat: number | null }
  | { readonly type: 'werewolf.sheriff.advance' }
  | { readonly type: 'werewolf.sheriff.endBySelfDestruct' };

export type SheriffCommand = SheriffAction & { readonly decisionId: string };

/** Ordinal in the persisted election path. Only the result display occurs twice. */
export function sheriffDecisionSerial(election: SheriffElectionState): number {
  switch (election.phase) {
    case 'registration':
      return 1;
    case 'candidateSpeech':
      return 2;
    case 'firstVote':
      return 3;
    case 'result':
      return election.completedRounds.length === 1 ? 4 : 7;
    case 'runoffSpeech':
      return 5;
    case 'runoffVote':
      return 6;
    case 'completed':
      return 8;
  }
}

/** Every input phase occurs once per election. Ballot changes never reopen a phase. */
export function sheriffDecisionId(
  state: Pick<GameState, 'gameSequence' | 'sheriffElection'>,
): string {
  const election = state.sheriffElection;
  if (!election) throw new Error('[FAIL-FAST] Sheriff action without an election');
  return `${state.gameSequence}:sheriff:${sheriffDecisionSerial(election)}`;
}

/** Pin the action to the state that offered it, before submission or replay. */
export function sheriffCommand<T extends SheriffAction>(
  state: Pick<GameState, 'gameSequence' | 'sheriffElection'>,
  action: T,
): T & { readonly decisionId: string } {
  return { ...action, decisionId: sheriffDecisionId(state) };
}
