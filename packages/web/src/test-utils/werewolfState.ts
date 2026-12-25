/** Canonical minimal Werewolf state for client tests. */

import type { GameState } from '@game-judge/game-engine/games/werewolf/public';
import {
  GameStatus,
  projectWerewolfStateForUser,
} from '@game-judge/game-engine/games/werewolf/public';

/** Isolate a seat even for presentation fixtures that omit the login roster. */
export function werewolfSeatView(state: GameState, seat: number | null) {
  if (seat === null || state.players[seat] == null)
    return projectWerewolfStateForUser(state, 'test-observer');
  const occupant = state.roster[seat];
  if (occupant && 'userId' in occupant && typeof occupant.userId === 'string')
    return projectWerewolfStateForUser(state, occupant.userId);
  const userId = `test-viewer-${seat}`;
  return projectWerewolfStateForUser(
    {
      ...state,
      roster: { ...state.roster, [seat]: { seat, userId, profile: { displayName: userId } } },
    },
    userId,
  );
}

export function buildWerewolfTestView(overrides: Partial<GameState> = {}, userId?: string) {
  const state = buildWerewolfTestState(overrides);
  return projectWerewolfStateForUser(state, userId ?? state.hostUserId);
}

export function buildWerewolfTestState(overrides: Partial<GameState> = {}): GameState {
  return {
    gameType: 'werewolf',
    roomCode: '1234',
    hostUserId: 'host',
    status: GameStatus.Unseated,
    templateRoles: [],
    players: {},
    roleViewedSeats: [],
    roster: {},
    nightState: null,
    isAudioPlaying: false,
    audioBatchId: 0,
    gameSequence: 0,
    pendingAudioEffects: [],
    ...overrides,
  };
}
