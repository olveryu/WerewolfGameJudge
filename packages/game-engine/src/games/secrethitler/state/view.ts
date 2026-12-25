/** Client state is an allowlist. A result identifies its source, never the previous hand or votes. */
import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import { getBotSeats } from '../../../platform/room/seating';
import { secrethitlerActionId } from '../commands/actionId';
import {
  getSecrethitlerPersonalView,
  getSecrethitlerViewModel,
  type SecrethitlerPersonalView,
  type SecrethitlerViewModel,
} from '../domain/visibility';
import { getSecrethitlerUserSeat, type SecrethitlerState } from './types';

function publicPhase(state: SecrethitlerState) {
  const { phase } = state;
  const { kind } = phase;
  switch (kind) {
    case 'lobby':
    case 'viewing':
    case 'night':
      return { kind } as const;
    case 'election':
      return {
        kind,
        presidentSeat: phase.presidentSeat,
        preselectedChancellorSeat: phase.preselectedChancellorSeat,
      } as const;
    case 'voting':
      return { kind, deadlineAt: phase.deadlineAt } as const;
    case 'legislativePresident':
    case 'vetoResponse':
    case 'investigationResult':
      return { kind, presidentSeat: phase.presidentSeat } as const;
    case 'legislativeChancellor':
      return {
        kind,
        chancellorSeat: phase.chancellorSeat,
        vetoRejected: phase.vetoRejected,
      } as const;
    case 'executive':
      return {
        kind,
        presidentSeat: phase.presidentSeat,
        power: phase.power,
        eligibleSeats:
          phase.power === 'policyPeek'
            ? []
            : state.livingSeats.filter(
                (seat) =>
                  seat !== phase.presidentSeat &&
                  (phase.power !== 'investigate' || !state.investigatedSeats.includes(seat)),
              ),
      } as const;
    case 'publicResult':
      return {
        kind,
        previousKind: phase.previous.kind,
        policy: phase.policy,
        vetoApproved: phase.vetoApproved,
        chaosPolicy: phase.chaosPolicy,
        deadlineAt: phase.deadlineAt,
      } as const;
    case 'ended':
      return { kind, winner: phase.winner, reason: phase.reason } as const;
  }
}

export interface SecrethitlerView extends BaseGameState<'secrethitler'> {
  readonly userId: string;
  readonly config: SecrethitlerState['config'];
  readonly roster: SecrethitlerState['roster'];
  readonly phase: ReturnType<typeof publicPhase>;
  readonly gameSequence: number;
  readonly actionId: string;
  readonly roleViewedSeats: readonly number[];
  readonly pendingAudioEffects: SecrethitlerState['pendingAudioEffects'];
  readonly audioBatchId: number;
  readonly isAudioPlaying: boolean;
  readonly lastPublicResult: SecrethitlerState['lastPublicResult'];
  readonly model: SecrethitlerViewModel;
  readonly controlled: readonly SecrethitlerPersonalView[];
}

export function projectSecrethitlerStateForUser(
  state: SecrethitlerState,
  userId: string,
): SecrethitlerView {
  const host = userId === state.hostUserId;
  return {
    gameType: state.gameType,
    roomCode: state.roomCode,
    hostUserId: state.hostUserId,
    userId,
    config: state.config,
    roster: state.roster,
    phase: publicPhase(state),
    gameSequence: state.gameSequence,
    actionId: secrethitlerActionId(state),
    roleViewedSeats: state.roleViewedSeats,
    pendingAudioEffects: host ? state.pendingAudioEffects : [],
    audioBatchId: state.audioBatchId,
    isAudioPlaying: state.isAudioPlaying,
    lastPublicResult: state.lastPublicResult,
    model: getSecrethitlerViewModel(state, getSecrethitlerUserSeat(state, userId)),
    controlled: host
      ? getBotSeats(state.roster).map((seat) => getSecrethitlerPersonalView(state, seat))
      : [],
  };
}

/** The assistant always uses the account model, independently of test-seat controls. */
export function selectSecrethitlerViewModel(
  view: SecrethitlerView,
  controlledSeat: number | null,
): SecrethitlerViewModel {
  if (controlledSeat === null) return view.model;
  const controlled = view.controlled.find(({ mySeat }) => mySeat === controlledSeat);
  if (!controlled) throw new Error('[FAIL-FAST] Missing controlled Secret Hitler seat');
  return { ...view.model, ...controlled };
}
