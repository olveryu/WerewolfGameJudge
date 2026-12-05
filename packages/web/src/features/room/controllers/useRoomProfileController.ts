/** Shared player-profile target and profile action controller. */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useCallback, useMemo, useRef, useState } from 'react';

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

export interface RoomProfileSelection {
  readonly target: RoomProfileTarget;
  readonly isSelf: boolean;
}

export interface RoomProfileController {
  readonly selection: RoomProfileSelection | null;
  readonly open: (target: RoomProfileTarget) => void;
  readonly close: () => void;
  readonly kick: (seat: number) => void;
  readonly leaveSelf: () => void;
}

type RoomProfileCommand = {
  readonly kind: 'kick' | 'leave';
  readonly seat: number;
  readonly label: '移出' | '离座';
};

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

export function useRoomProfileController<TState extends BaseGameState<string>>({
  myUserId,
  kickSeat,
  leaveSeat,
}: UseRoomProfileControllerParams<TState>): RoomProfileController {
  const [target, setTarget] = useState<RoomProfileTarget | null>(null);
  const submissionRef = useRef<RoomOperationInFlight | null>(null);

  const open = useCallback(
    (nextTarget: RoomProfileTarget) => {
      if (myUserId === null) {
        throw new Error('Cannot open a room profile before user identity is available');
      }
      assertProfileTarget(nextTarget);
      if (target !== null) {
        throw new Error(`Cannot open profile for seat ${nextTarget.seat} while another is open`);
      }
      setTarget(nextTarget);
    },
    [myUserId, target],
  );

  const close = useCallback(() => {
    if (target === null) {
      throw new Error('Cannot close a room profile when none is open');
    }
    setTarget(null);
  }, [target]);

  const submit = useCallback(
    (command: RoomProfileCommand, execute: () => Promise<DispatchOutcome<TState>>) => {
      if (submissionRef.current !== null) {
        throw new RoomOperationConflictError(command.label, submissionRef.current);
      }
      setTarget(null);
      const submission = Promise.resolve().then(execute);
      submissionRef.current = { label: command.label, actionKey: command.kind };
      void submission
        .then(
          (result) => {
            if (isSuccessfulRoomCommand(result)) return;
            const reason = getRoomCommandFailureReason(result);
            roomScreenLog.warn(`${command.kind} seat rejected`, { seat: command.seat, reason });
            presentRoomCommandFailure(`${command.label}失败`, result, translateReasonCode(reason));
          },
          (error: unknown) => {
            handleError(error, {
              label: command.label,
              logger: roomScreenLog,
              alertMessage: '房间响应异常，请重新进入房间后重试',
              feedback: REENTER_ROOM_ACTION,
            });
          },
        )
        .finally(() => {
          submissionRef.current = null;
        });
    },
    [],
  );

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

  const selection = useMemo(
    (): RoomProfileSelection | null =>
      target === null
        ? null
        : { target, isSelf: getRoomOccupantUserId(target.occupant) === myUserId },
    [myUserId, target],
  );

  return { selection, open, close, kick, leaveSelf };
}
