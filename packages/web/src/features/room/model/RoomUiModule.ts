/** Game-neutral room-screen contribution consumed by the room resolver. */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { type ComponentType, createElement } from 'react';

import type { RoomRecord } from '@/features/room/model/RoomDirectory';

export type RoomEntryReason = { readonly showCreationShareOnce: (open: () => void) => void } | null;

export function createRoomEntryReason(): NonNullable<RoomEntryReason> {
  let shown = false;
  return {
    showCreationShareOnce(open) {
      if (shown) return;
      open();
      shown = true;
    },
  };
}

export interface GameRoomScreenProps<TGameType extends string = GameType> {
  readonly room: RoomRecord<TGameType>;
  readonly entryReason: RoomEntryReason;
  readonly onOpenMusicSettings: () => void;
  readonly onOpenRoomSettings: () => void;
  readonly onOpenUserSettings: () => void;
}

export interface RoomUiModule<TGameType extends string = GameType> {
  readonly gameType: TGameType;
  readonly roomScreen: ComponentType<GameRoomScreenProps<TGameType>>;
}

/** Production-erased room UI after a canonical catalog registration. */
export interface RegisteredRoomUiModule<TGameType extends GameType = GameType> {
  readonly gameType: TGameType;
  readonly roomScreen: ComponentType<GameRoomScreenProps>;
}

export function registerRoomUiModule<TGameType extends GameType>(
  module: RoomUiModule<TGameType>,
): RegisteredRoomUiModule<TGameType> {
  const GameRoomScreen = module.roomScreen;
  function RegisteredRoomScreen(props: GameRoomScreenProps) {
    if (props.room.gameType !== module.gameType) {
      throw new Error(
        `Room ${props.room.roomCode} resolved ${props.room.gameType} through ${module.gameType}`,
      );
    }
    const room: RoomRecord<TGameType> = { ...props.room, gameType: module.gameType };
    return createElement(GameRoomScreen, { ...props, room });
  }
  return { gameType: module.gameType, roomScreen: RegisteredRoomScreen };
}
