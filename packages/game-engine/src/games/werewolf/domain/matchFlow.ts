import { GameStatus } from './models/GameStatus';
import type { GameState, SheriffElectionState } from './protocol/types';
import type { StateAction } from './reducer/types';

type FirstDayEntry =
  | { readonly status: GameStatus.Day; readonly sheriffElection: SheriffElectionState }
  | { readonly status: GameStatus.Ended; readonly sheriffElection: undefined };

/** Dawn either opens a fresh election or hands the table back to its in-person host. */
export function enterFirstDay(state: GameState): FirstDayEntry {
  if (!state.rules?.isSheriffElectionEnabled) {
    return { status: GameStatus.Ended, sheriffElection: undefined };
  }
  return {
    status: GameStatus.Day,
    sheriffElection: {
      phase: 'registration',
      decisionSerial: 1,
      registeredSeats: [],
      withdrawnSeats: [],
      completedRounds: [],
    },
  };
}

/** Only a completed hosting task earns the first-night record. A restart is not a handoff. */
export function handsOffHosting(state: GameState, events: readonly StateAction[]): boolean {
  return events.some(
    (event) =>
      event.type === 'COMPLETE_SHERIFF_ELECTION' ||
      (event.type === 'END_NIGHT' && enterFirstDay(state).status === GameStatus.Ended),
  );
}
