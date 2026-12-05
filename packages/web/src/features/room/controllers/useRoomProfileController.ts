/** Shared player-profile target and profile action controller. */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useCallback, useMemo, useReducer } from 'react';

import { presentRoomCommandFailure } from '@/features/room/link/presentRoomCommandFailure';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import type { RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import { getRoomOccupantUserId } from '@/features/room/model/RoomOccupant';
import { REENTER_ROOM_ACTION } from '@/features/room/navigation/roomFlowNavigation';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { handleError } from '@/utils/errorPipeline';
import { translateReasonCode } from '@/utils/errorUtils';
import { roomScreenLog } from '@/utils/logger';

import { RoomOperationConflictError, type RoomOperationInFlight } from './roomOperationConflict';

interface UseRoomProfileControllerParams<TState extends BaseGameState<string>> {
  readonly myUserId: string | null;
  readonly kickSeat?: (seat: number) => Promise<DispatchOutcome<TState>>;
  readonly leaveSeat?: () => Promise<DispatchOutcome<TState>>;
}

/** The seat action pressed on the open card and still in flight. */
export type RoomProfileCommandKind = 'kick' | 'leave';

export interface RoomProfileSelection {
  readonly target: RoomProfileTarget;
  readonly isSelf: boolean;
  /** The card's seat action in flight; the card stays open and held until it settles. */
  readonly pendingCommand: RoomProfileCommandKind | null;
}

export interface RoomProfileController {
  readonly selection: RoomProfileSelection | null;
  readonly open: (target: RoomProfileTarget) => void;
  readonly close: () => void;
  readonly kick: (seat: number) => void;
  readonly leaveSelf: () => void;
}

type RoomProfileCommand = {
  readonly kind: RoomProfileCommandKind;
  readonly seat: number;
  readonly label: '移出' | '离座';
};

/**
 * The card's state machine, and the profile command's single-flight lock: a seat action runs only
 * from the open card, and the card stays open (held) until the command settles, so no other card
 * can be opened and pressed meanwhile. Success closes the card; a failure returns it to `open` for
 * a retry (docs/DESIGN.md「浮层」).
 */
type RoomProfileControllerState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'open'; readonly target: RoomProfileTarget }
  | {
      readonly kind: 'submitting';
      readonly target: RoomProfileTarget;
      readonly command: RoomProfileCommand;
    };

type RoomProfileControllerEvent =
  | { readonly kind: 'OPEN'; readonly target: RoomProfileTarget }
  | { readonly kind: 'CLOSE' }
  | { readonly kind: 'SUBMIT'; readonly command: RoomProfileCommand }
  | { readonly kind: 'SUCCEED' }
  | { readonly kind: 'FAIL' };

function transitionRoomProfileController(
  state: RoomProfileControllerState,
  event: RoomProfileControllerEvent,
): RoomProfileControllerState {
  switch (state.kind) {
    case 'idle':
      if (event.kind === 'OPEN') return { kind: 'open', target: event.target };
      break;
    case 'open':
      if (event.kind === 'CLOSE') return { kind: 'idle' };
      if (event.kind === 'SUBMIT') {
        return { kind: 'submitting', target: state.target, command: event.command };
      }
      break;
    case 'submitting':
      if (event.kind === 'SUCCEED') return { kind: 'idle' };
      if (event.kind === 'FAIL') return { kind: 'open', target: state.target };
      break;
  }
  throw new Error(`Invalid room profile transition: ${state.kind} + ${event.kind}`);
}

function assertProfileTarget(target: RoomProfileTarget): void {
  if (target.seat !== null && (!Number.isSafeInteger(target.seat) || target.seat < 0)) {
    throw new Error(`Profile target seat must be a non-negative safe integer: ${target.seat}`);
  }
  if (target.occupant.kind === 'human' && target.occupant.userId.length === 0) {
    throw new Error('Profile target userId must be non-empty');
  }
  if (target.rosterName.length === 0) {
    throw new Error('Profile target rosterName must be non-empty');
  }
}

function inFlight(command: RoomProfileCommand): RoomOperationInFlight {
  return { label: command.label, actionKey: command.kind };
}

export function useRoomProfileController<TState extends BaseGameState<string>>({
  myUserId,
  kickSeat,
  leaveSeat,
}: UseRoomProfileControllerParams<TState>): RoomProfileController {
  const [state, dispatch] = useReducer(transitionRoomProfileController, { kind: 'idle' });

  const open = useCallback(
    (nextTarget: RoomProfileTarget) => {
      if (myUserId === null) {
        throw new Error('Cannot open a room profile before user identity is available');
      }
      assertProfileTarget(nextTarget);
      if (state.kind !== 'idle') {
        throw new Error(
          `Cannot open profile for seat ${nextTarget.seat} while the controller is ${state.kind} (seat ${state.target.seat})`,
        );
      }
      dispatch({ kind: 'OPEN', target: nextTarget });
    },
    [myUserId, state],
  );

  const close = useCallback(() => {
    if (state.kind !== 'open') {
      throw new Error(`Cannot close a room profile while the controller is ${state.kind}`);
    }
    dispatch({ kind: 'CLOSE' });
  }, [state.kind]);

  const submit = useCallback(
    (command: RoomProfileCommand, execute: () => Promise<DispatchOutcome<TState>>) => {
      if (state.kind === 'submitting') {
        throw new RoomOperationConflictError(command.label, inFlight(state.command));
      }
      dispatch({ kind: 'SUBMIT', command });
      void Promise.resolve()
        .then(execute)
        .then(
          (result) => {
            if (isSuccessfulRoomCommand(result)) {
              dispatch({ kind: 'SUCCEED' });
              return;
            }
            dispatch({ kind: 'FAIL' });
            const reason = getRoomCommandFailureReason(result);
            roomScreenLog.warn(`${command.kind} seat rejected`, { seat: command.seat, reason });
            presentRoomCommandFailure(`${command.label}失败`, result, translateReasonCode(reason));
          },
          (error: unknown) => {
            dispatch({ kind: 'FAIL' });
            handleError(error, {
              label: command.label,
              logger: roomScreenLog,
              alertMessage: '房间响应异常，请重新进入房间后重试',
              feedback: REENTER_ROOM_ACTION,
            });
          },
        );
    },
    [state],
  );

  const target = state.kind === 'idle' ? null : state.target;

  const kick = useCallback(
    (seat: number) => {
      if (target === null) throw new Error('Cannot kick from a room profile when none is open');
      if (target.seat !== seat) {
        throw new Error(`Profile target seat ${target.seat} does not match kick seat ${seat}`);
      }
      if (getRoomOccupantUserId(target.occupant) === myUserId) {
        throw new Error('Cannot kick the current user through the profile controller');
      }
      if (kickSeat === undefined) throw new Error('Seat kick is not configured');
      submit({ kind: 'kick', seat, label: '移出' }, () => kickSeat(seat));
    },
    [kickSeat, myUserId, submit, target],
  );

  const leaveSelf = useCallback(() => {
    if (target === null)
      throw new Error('Cannot leave a seat from a room profile when none is open');
    if (getRoomOccupantUserId(target.occupant) !== myUserId) {
      throw new Error(`Profile target at seat ${target.seat} is not the current user`);
    }
    if (target.seat === null)
      throw new Error('Cannot leave a numbered seat from a seatless profile');
    if (leaveSeat === undefined) throw new Error('Seat leave is not configured');
    submit({ kind: 'leave', seat: target.seat, label: '离座' }, leaveSeat);
  }, [leaveSeat, myUserId, submit, target]);

  const pendingCommand = state.kind === 'submitting' ? state.command.kind : null;
  const selection = useMemo(
    (): RoomProfileSelection | null =>
      target === null
        ? null
        : {
            target,
            isSelf: getRoomOccupantUserId(target.occupant) === myUserId,
            pendingCommand,
          },
    [myUserId, pendingCommand, target],
  );

  return { selection, open, close, kick, leaveSelf };
}
