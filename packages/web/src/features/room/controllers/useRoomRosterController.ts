/** Bind standard roster controllers and actions; lifecycle permissions remain with the caller. */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import type { RoomSeatProfile } from '@game-judge/game-engine/platform/room/roster';

import type { KeyGroup } from '@/components/keyGroup';
import type { User } from '@/contexts/AuthContext';
import type { RoomSetupCapabilitiesInput } from '@/features/room/model/RoomCapabilities';

import type { RoomCommandSubmission } from './useRoomCommandSubmission';
import { useRoomHostOperations } from './useRoomHostOperations';
import {
  type RoomProfileController,
  type RoomSeatRemoval,
  useRoomProfileController,
} from './useRoomProfileController';
import type { RoomSeating } from './useRoomSeatCommands';
import { type RoomSeatController, useRoomSeatController } from './useRoomSeatController';
import { useStandardSeatCommands } from './useStandardSeatCommands';

interface RoomRosterController {
  readonly seatController: RoomSeatController;
  readonly profile: RoomProfileController;
  readonly actions: Pick<
    RoomSetupCapabilitiesInput,
    'requestTakeSeat' | 'requestMoveSeat' | 'leaveSeat' | 'kickSeat' | 'clearSeats' | 'fillBots'
  > & { readonly openProfile: RoomProfileController['open'] };
}

/** Bind roster commands without taking over game-owned phase or profile permissions. */
export function useRoomRosterController<TState extends BaseGameState<string>>(
  params: RoomSeating<TState, RoomSeatProfile> & {
    readonly user: User;
    readonly mySeat: number | null;
    readonly submitOperation: RoomCommandSubmission<TState>['submit'];
    /** The room's key group; the profile card's seat actions are submit keys of it. */
    readonly commands: KeyGroup;
    /** The game's own removal outside the lobby (`RoomSeatRemoval`); null or omitted without one. */
    readonly seatRemoval?: RoomSeatRemoval<TState> | null;
  },
): RoomRosterController {
  const seats = useStandardSeatCommands(params, params.user);
  const seatController = useRoomSeatController({
    currentSeat: params.mySeat,
    takeSeat: seats.takeSeat,
  });
  const profile = useRoomProfileController({
    myUserId: params.user.id,
    submission: { commands: params.commands, submit: params.submitOperation },
    kickSeat: seats.kickSeat,
    seatRemoval: params.seatRemoval,
    leaveSeat: seats.leaveSeat,
  });
  const host = useRoomHostOperations({
    clearSeats: seats.clearSeats,
    fillBots: seats.fillBots,
    submitOperation: params.submitOperation,
  });
  return {
    seatController,
    profile,
    actions: {
      requestTakeSeat: seatController.requestTakeSeat,
      requestMoveSeat: seatController.requestMoveSeat,
      leaveSeat: profile.leaveSelf,
      kickSeat: profile.kick,
      clearSeats: host.requestClearSeats,
      fillBots: host.requestFillBots,
      openProfile: profile.open,
    },
  };
}
