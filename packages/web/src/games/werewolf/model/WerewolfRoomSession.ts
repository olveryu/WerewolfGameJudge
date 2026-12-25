/** The Werewolf room link: authorized WerewolfView in, public commands out. */

import type {
  WerewolfPublicCommand,
  WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';

import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import type { RoomLink } from '@/platform/realtime/types';

export type WerewolfRoomSession = RoomLink<WerewolfView, WerewolfPublicCommand>;

/** The shared single-flight submit bound to the werewolf session. */
export type WerewolfSubmit = ReadyRoomSession<WerewolfView, WerewolfPublicCommand>['submit'];
