/** Pure Pictionary event reducer. */

import {
  applyRelayEntryAppended,
  applyRelayPhaseChanged,
  applyRelayRoundStarted,
  clearRelayRound,
} from '../../../platform/room/relay/evolve';
import { finishRelayStage } from '../../../platform/room/relay/stage';
import { mergeRoomSeatProfile } from '../../../platform/room/roster';
import { applyRosterChanges, isBotOccupant } from '../../../platform/room/seating';
import {
  getPictionaryExpectedKind,
  type PictionaryEntry,
  type PictionaryState,
} from '../state/types';
import type { PictionaryEvent } from './events';

function applySeatChanges(
  state: PictionaryState,
  event: Extract<PictionaryEvent, { readonly type: 'pictionary.seats.changed' }>,
): PictionaryState {
  return { ...state, roster: applyRosterChanges(state.roster, event.changes) };
}

export function evolvePictionaryState(
  state: PictionaryState,
  event: PictionaryEvent,
): PictionaryState {
  switch (event.type) {
    case 'pictionary.seats.changed':
      return applySeatChanges(state, event);
    case 'pictionary.profile.updated': {
      const occupant = state.roster[event.seat];
      if (occupant == null || isBotOccupant(occupant)) {
        throw new Error(`Pictionary profile event references empty seat ${event.seat}`);
      }
      return {
        ...state,
        roster: {
          ...state.roster,
          [event.seat]: {
            ...occupant,
            profile: mergeRoomSeatProfile(occupant.profile, event.profile),
          },
        },
      };
    }
    case 'pictionary.config.updated':
      return { ...state, config: event.config };
    case 'pictionary.words.requested':
      return {
        ...state,
        phase: 'dealing',
        phaseRevision: state.phaseRevision + 1,
        roundId: event.roundId,
        dealFailed: false,
      };
    case 'pictionary.round.started':
      return {
        ...state,
        ...applyRelayRoundStarted(state, {
          participants: event.participants,
          seatOrder: event.seatOrder,
          stepOffsets: event.stepOffsets,
          chains: event.chains,
          deadlineAt: event.deadlineAt,
        }),
        roundId: event.roundId,
        promptWords: event.promptWords,
        dealFailed: false,
        reservations: [],
        revealSettlementPending: true,
      };
    case 'pictionary.task.submitted':
      return {
        ...state,
        ...applyRelayEntryAppended(state, event.chainId, event.entry),
        reservations: state.reservations.filter(
          (item) => item.authorSeat !== event.entry.authorSeat,
        ),
      };
    case 'pictionary.drawing.reserved':
      return {
        ...state,
        reservations: [
          ...state.reservations.filter((item) => item.authorSeat !== event.reservation.authorSeat),
          event.reservation,
        ],
      };
    case 'pictionary.phase.changed':
      return {
        ...state,
        ...applyRelayPhaseChanged(state, event),
        chains:
          event.phase === 'transition'
            ? finishRelayStage<PictionaryEntry>(state, (id, authorSeat) => ({
                id,
                authorSeat,
                kind: 'missed',
                timedOut: true,
                expectedKind: getPictionaryExpectedKind(state.stepIndex),
              }))
            : state.chains,
        reservations: event.phase === 'answering' ? state.reservations : [],
        revealSettlementPending: event.phase === 'gallery' ? false : state.revealSettlementPending,
      };
    case 'pictionary.words.unavailable':
    case 'pictionary.game.returnedToLobby':
      return {
        ...state,
        ...clearRelayRound<PictionaryEntry>(state),
        dealFailed: event.type === 'pictionary.words.unavailable',
        reservations: [],
        revealSettlementPending: false,
      };
  }
  const exhaustive: never = event;
  return exhaustive;
}
