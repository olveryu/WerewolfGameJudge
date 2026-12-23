/** Builds each viewer's Forehead view from allowed fields only. */

import { getBotDisplayName } from '../../../platform/room/getBotDisplayName';
import { isBotSeat } from '../../../platform/room/seating';
import {
  type ForeheadMatch,
  type ForeheadPlayer,
  type ForeheadState,
  getForeheadUserSeat,
} from '../state/types';
import type {
  ForeheadBoard,
  ForeheadIdentity,
  ForeheadSeatPanel,
  ForeheadSelfView,
  ForeheadView,
  ForeheadViewPhase,
} from '../state/view';
import { findForeheadHostPlayer, getForeheadCandidatePanel } from './panel';
import { getForeheadPenalty, getForeheadSeatStatus } from './progress';
import { isForeheadTestGame } from './result';
import { getForeheadCurrentSeat } from './turn';

function projectBoard(match: ForeheadMatch): ForeheadBoard {
  return {
    themes: match.themes,
    isTest: isForeheadTestGame(match.players),
    lap: match.lap,
    turnSequence: match.turnSequence,
    currentSeat: getForeheadCurrentSeat(match),
    seats: match.players.map((player) => ({
      seat: player.seat,
      displayName: player.profile?.displayName ?? getBotDisplayName(player.seat),
      isBot: player.userId === null,
      status: getForeheadSeatStatus(player),
      isRemoved: player.isRemoved,
      penalty: getForeheadPenalty(player.askCount, player.wrongIds.length),
    })),
  };
}

/**
 * One seat's private panel.
 * @param shieldedHost The participating host behind a controlled test seat: their own identity
 *   stays hidden from them and the candidates come from the shielded panel. Null otherwise.
 */
function projectPanel(
  match: ForeheadMatch,
  player: ForeheadPlayer,
  shieldedHost: ForeheadPlayer | null,
): ForeheadSeatPanel {
  const others = match.players
    .filter((other) => other.seat !== player.seat && other.seat !== shieldedHost?.seat)
    .map((other): ForeheadIdentity => ({ seat: other.seat, cardId: other.answerId }));
  switch (getForeheadSeatStatus(player)) {
    case 'active':
      return {
        kind: 'active',
        seat: player.seat,
        candidateIds: getForeheadCandidatePanel(player, shieldedHost),
        wrongIds: player.wrongIds,
        others,
      };
    case 'solved':
      return {
        kind: 'solved',
        seat: player.seat,
        cardId: player.answerId,
        candidateIds: getForeheadCandidatePanel(player, shieldedHost),
        wrongIds: player.wrongIds,
        others,
      };
    case 'surrendered':
      return { kind: 'surrendered', seat: player.seat, others };
    case 'exited':
      throw new Error(`[FAIL-FAST] Forehead seat ${player.seat} has left and has no panel`);
  }
}

/** Access needs both the live seat and the frozen participant to be this account. */
function projectSelf(state: ForeheadState, match: ForeheadMatch, userId: string): ForeheadSelfView {
  const player = match.players.find((entry) => entry.userId === userId);
  if (player === undefined) return { kind: 'spectator' };
  if (player.isRemoved) return { kind: 'removed' };
  if (getForeheadUserSeat(state, userId) !== player.seat) return { kind: 'spectator' };
  return projectPanel(match, player, null);
}

function projectControlled(
  state: ForeheadState,
  match: ForeheadMatch,
  userId: string,
): ForeheadSeatPanel[] {
  if (userId !== state.hostUserId) return [];
  const hostPlayer = findForeheadHostPlayer(match, userId);
  return match.players
    .filter((player) => player.userId === null && isBotSeat(state.roster, player.seat))
    .map((player) => projectPanel(match, player, hostPlayer));
}

function projectPhase(state: ForeheadState, userId: string): ForeheadViewPhase {
  switch (state.phase.kind) {
    case 'lobby':
      return { kind: 'lobby', endedWithoutSolver: state.phase.endedWithoutSolver };
    case 'playing': {
      const { match } = state.phase;
      return {
        kind: 'playing',
        board: projectBoard(match),
        self: projectSelf(state, match, userId),
        controlled: projectControlled(state, match, userId),
      };
    }
    case 'ended':
      return { kind: 'ended', result: state.phase.result };
  }
}

/** The complete network view of one signed-in account; nothing else leaves the Worker. */
export function projectForeheadStateForUser(state: ForeheadState, userId: string): ForeheadView {
  return {
    gameType: state.gameType,
    roomCode: state.roomCode,
    hostUserId: state.hostUserId,
    config: state.config,
    roster: state.roster,
    gameSequence: state.gameSequence,
    phase: projectPhase(state, userId),
  };
}
