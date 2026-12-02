/** Game-neutral client module contract consumed by the room, config and guide routes. */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { ComponentType } from 'react';

import type { GameNavigationContribution } from '@/features/navigation/model/GameNavigationContribution';
import type { GameConfigDialog } from '@/features/room/config/createGameConfigScreen';
import type { RoomAccountCapability } from '@/features/room/model/RoomAccountCapability';
import type { RegisteredRoomUiModule } from '@/features/room/model/RoomUiModule';
import type { RoomLinkFactory } from '@/platform/realtime/RoomLinkFactory';
import type { AudioService } from '@/services/infra/AudioService';

export interface ClientGameModule<
  TGameType extends GameType = GameType,
> extends RegisteredRoomUiModule<TGameType> {
  readonly navigation: GameNavigationContribution<TGameType>;
  readonly roomAccount: RoomAccountCapability<TGameType>;
  readonly roomConfigDialog: ComponentType<GameConfigDialog>;
  /**
   * The shared assistant bound to the module session, mounted by the app root once loaded; null
   * for a game without an assistant.
   */
  readonly assistantOverlay: ComponentType | null;
}

export interface ClientGameModuleDependencies {
  readonly roomLinks: RoomLinkFactory;
  readonly audioService: AudioService;
}

/** A game's statically imported factory, initialized only when that game is requested. */
export type ClientGameModuleFactory<TGameType extends GameType> = (
  dependencies: ClientGameModuleDependencies,
) => ClientGameModule<TGameType>;
