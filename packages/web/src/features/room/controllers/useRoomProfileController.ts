/** Shared player-profile target and profile action controller. */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useCallback, useReducer } from 'react';

import type { SubmitKey } from '@/components/keyPress';
import { confirmAction } from '@/features/room/confirm';
import { useScopedConfirm } from '@/features/room/hooks/useScopedConfirm';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import type { RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import { getRoomOccupantUserId } from '@/features/room/model/RoomOccupant';
import type { DispatchOutcome } from '@/platform/realtime/types';

import type { RoomCommandSubmission } from './useRoomCommandSubmission';

/** The actionKeys the card's seat actions submit with (the room's single-flight submission). */
const ROOM_PROFILE_ACTION_KEYS = {
  kick: 'room-profile-kick',
  leave: 'room-profile-leave',
} as const;

/** Removing one seated player outside the lobby, as the game's own command does it. */
export interface RoomSeatRemovalAction<TState extends BaseGameState<string>> {
  /** The removal this question answers for: the game, its phase and the occupant. */
  readonly subject: string;
  /** What removing this player means now, shown under the question. */
  readonly consequence: string;
  readonly execute: () => Promise<DispatchOutcome<TState>>;
}

/**
 * A game's removal of seated players while a round runs or has ended, where `room.seat.kick` does
 * not apply. Returns null for a target its seat no longer holds.
 */
export type RoomSeatRemoval<TState extends BaseGameState<string>> = (
  target: RoomProfileTarget & { readonly seat: number },
) => RoomSeatRemovalAction<TState> | null;

interface UseRoomProfileControllerParams<TState extends BaseGameState<string>> {
  readonly myUserId: string | null;
  /** The room's group and single-command submit: the card's seat actions are single commands. */
  readonly submission: Pick<RoomCommandSubmission<TState>, 'commands' | 'submit'>;
  readonly kickSeat?: (seat: number) => Promise<DispatchOutcome<TState>>;
  /** Replaces the lobby kick for as long as the game supplies it. */
  readonly seatRemoval?: RoomSeatRemoval<TState> | null;
  readonly leaveSeat?: () => Promise<DispatchOutcome<TState>>;
}

export interface RoomProfileSelection {
  readonly target: RoomProfileTarget;
  readonly isSelf: boolean;
  /** Stable even if the command's snapshot removes the corresponding submit key. */
  readonly seatActionKey: string | null;
  /** 移出 (someone else's numbered seat) as a room submit key; null for a self or seatless target. */
  readonly kickKey: SubmitKey | null;
  /** 离座 (the viewer's own numbered seat) as a room submit key; null otherwise. */
  readonly leaveKey: SubmitKey | null;
}

export interface RoomProfileController {
  readonly selection: RoomProfileSelection | null;
  readonly open: (target: RoomProfileTarget) => void;
  readonly close: () => void;
  readonly kick: (seat: number) => void;
  readonly leaveSelf: () => void;
}

/**
 * The card's state machine. A seat action runs only from the open card through the room's
 * single-flight submission; while it runs the card holds (no close, backdrop or Escape), so no
 * other card can be opened and pressed meanwhile. Success closes the card; a failure (presented by
 * the submission) leaves it open for a retry (docs/DESIGN.md「浮层」).
 */
type RoomProfileControllerState =
  { readonly kind: 'idle' } | { readonly kind: 'open'; readonly target: RoomProfileTarget };

type RoomProfileControllerEvent =
  { readonly kind: 'OPEN'; readonly target: RoomProfileTarget } | { readonly kind: 'CLOSE' };

function transitionRoomProfileController(
  state: RoomProfileControllerState,
  event: RoomProfileControllerEvent,
): RoomProfileControllerState {
  if (state.kind === 'idle' && event.kind === 'OPEN') return { kind: 'open', target: event.target };
  if (state.kind === 'open' && event.kind === 'CLOSE') return { kind: 'idle' };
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

export function useRoomProfileController<TState extends BaseGameState<string>>({
  myUserId,
  submission,
  kickSeat,
  seatRemoval = null,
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

  const { running } = submission.commands;
  const close = useCallback(() => {
    if (state.kind !== 'open') {
      throw new Error(`Cannot close a room profile while the controller is ${state.kind}`);
    }
    // The card holds while its own seat action runs (PlayerProfileCard reads it from the group).
    const inFlight = running()?.key;
    if (inFlight === ROOM_PROFILE_ACTION_KEYS.kick || inFlight === ROOM_PROFILE_ACTION_KEYS.leave) {
      throw new Error('Cannot close a room profile while its seat action is in flight');
    }
    dispatch({ kind: 'CLOSE' });
  }, [running, state.kind]);

  const target = state.kind === 'idle' ? null : state.target;
  const isSelf = target !== null && getRoomOccupantUserId(target.occupant) === myUserId;
  // A numbered seat has exactly one seat action: 离座 on the viewer's own seat, 移出 on anyone else's.
  const seatAction =
    target === null || target.seat === null
      ? null
      : {
          key: isSelf ? ROOM_PROFILE_ACTION_KEYS.leave : ROOM_PROFILE_ACTION_KEYS.kick,
          seat: target.seat,
        };
  const seatActionKey = seatAction === null ? null : seatAction.key;
  const removal =
    seatRemoval === null || isSelf || target === null || target.seat === null
      ? null
      : seatRemoval(target);
  const askRemoval = useScopedConfirm(() => (removal === null ? null : removal.subject));
  // A success closes the card; a failure has been presented (and logged) by the submission and
  // leaves the card open for a retry.
  const closeOnSuccess = (succeeded: boolean) => {
    if (succeeded) dispatch({ kind: 'CLOSE' });
  };
  const lobbyKickKey =
    seatRemoval !== null || seatAction === null || seatAction.key !== ROOM_PROFILE_ACTION_KEYS.kick
      ? null
      : commandSubmitKey(
          ROOM_PROFILE_ACTION_KEYS.kick,
          '移出',
          (actionKey) => {
            if (kickSeat === undefined) throw new Error('Seat kick is not configured');
            const { seat } = seatAction;
            return submission
              .submit('移出', () => kickSeat(seat), { actionKey })
              .then(closeOnSuccess);
          },
          {
            // Removing a player is a destructive entry (danger-outline): the press asks first.
            ask: (run) =>
              confirmAction({
                label: `将${seatAction.seat + 1}号移出座位？`,
                tone: 'danger',
                confirmText: '移出座位',
                onConfirm: run,
              }),
          },
        );
  const removalKey =
    removal === null || target === null || target.seat === null
      ? null
      : commandSubmitKey(
          ROOM_PROFILE_ACTION_KEYS.kick,
          '移出',
          (actionKey) =>
            submission.submit('移出', removal.execute, { actionKey }).then(closeOnSuccess),
          {
            ask: (run) =>
              askRemoval(ROOM_PROFILE_ACTION_KEYS.kick, removal.subject, {
                label: `将${target.seat + 1}号「${target.rosterName}」移出座位？`,
                body: removal.consequence,
                tone: 'danger',
                confirmText: '移出座位',
                onConfirm: run,
              }),
          },
        );
  const kickKey = removalKey ?? lobbyKickKey;
  const leaveKey =
    seatAction === null || seatAction.key !== ROOM_PROFILE_ACTION_KEYS.leave
      ? null
      : commandSubmitKey(ROOM_PROFILE_ACTION_KEYS.leave, '离座', (actionKey) => {
          if (leaveSeat === undefined) throw new Error('Seat leave is not configured');
          return submission.submit('离座', leaveSeat, { actionKey }).then(closeOnSuccess);
        });

  // The capabilities' executions (RoomCapabilities.canKickSeat / canLeaveSeat) run the card key's
  // work; the card's key (createRoomProfileCardModel) presses through them.
  const kick = (seat: number) => {
    if (target === null) throw new Error('Cannot kick from a room profile when none is open');
    if (target.seat !== seat) {
      throw new Error(`Profile target seat ${target.seat} does not match kick seat ${seat}`);
    }
    if (kickKey === null)
      throw new Error('Cannot kick the current user through the profile controller');
    void kickKey.action();
  };

  const leaveSelf = () => {
    if (target === null)
      throw new Error('Cannot leave a seat from a room profile when none is open');
    if (!isSelf) throw new Error(`Profile target at seat ${target.seat} is not the current user`);
    if (leaveKey === null) throw new Error('Cannot leave a numbered seat from a seatless profile');
    void leaveKey.action();
  };

  const selection: RoomProfileSelection | null =
    target === null ? null : { target, isSelf, seatActionKey, kickKey, leaveKey };

  return { selection, open, close, kick, leaveSelf };
}
