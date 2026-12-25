/** Settlement uses the frozen opening seats, not the roster at MVP selection. */

import { getMvpGoldenPacks, MVP_MIN_HUMAN_PLAYERS } from '../../../product/rewards/earnings';
import { getPlayerCount } from '../domain/models';
import { getRoleCamp } from '../domain/models/roles/camp';
import type { GameState } from '../domain/protocol/types';
import type { WerewolfGameEndedEffect } from './types';

type OpeningSeats = Pick<GameState, 'startingParticipants' | 'templateRoles'>;

function startedWithBots(state: OpeningSeats): boolean {
  if (!state.startingParticipants) throw new Error('Missing Werewolf starting participants');
  return state.startingParticipants.length !== getPlayerCount(state.templateRoles);
}

export function werewolfMvpPacks(state: OpeningSeats): number {
  return startedWithBots(state) ? 0 : getMvpGoldenPacks(getPlayerCount(state.templateRoles));
}

export function createWerewolfGameEndedEffect(
  state: GameState,
  finishedAt: number,
): WerewolfGameEndedEffect | null {
  if (state.startingParticipants === undefined)
    throw new Error('Missing Werewolf starting participants');
  if (startedWithBots(state)) return null;
  const players = state.startingParticipants.map(({ userId, seat }) => {
    const role = state.players[seat]?.role;
    if (role == null) {
      throw new Error(
        `[FAIL-FAST] Ended Werewolf game has no assigned role for occupied seat ${seat}`,
      );
    }
    return {
      userId,
      seat,
      role,
      team: getRoleCamp(role),
      outcome: null,
      score: null,
      details: null,
    };
  });

  return {
    type: 'werewolf.game.ended',
    payload: {
      roomCode: state.roomCode,
      finishedAt,
      participants: players.map(({ userId, role }) => ({ userId, role })),
      history: { practice: players.length < MVP_MIN_HUMAN_PLAYERS, players },
    },
  };
}
