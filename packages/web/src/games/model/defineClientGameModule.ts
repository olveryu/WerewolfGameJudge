/**
 * Shared assembly for session-based client game modules. A game declares its data — codec,
 * navigation definition, screens, predicates and its review — and this factory creates the room
 * session, binds the room-account capability, and binds the config and guide pages, the app
 * overlay and the room screen to that one session.
 */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { type ComponentType, createElement } from 'react';

import { AssistantOverlay } from '@/features/assistant/components/AssistantOverlay';
import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import {
  bindGameNavigation,
  type GameNavigationDefinition,
} from '@/features/navigation/model/GameNavigationContribution';
import { gameConfigCreateParentPath } from '@/features/navigation/model/gamePaths';
import {
  createGameConfigDefiner,
  type GameConfigDefiner,
  type GameConfigDialog,
  type GameConfigScreen,
  type GameConfigScreenFrame,
} from '@/features/room/config/createGameConfigScreen';
import { useRoomLinkSnapshot } from '@/features/room/controllers/useRoomLinkSnapshot';
import { createLinkRoomAccountCapability } from '@/features/room/link/LinkRoomAccountCapability';
import { type GameRoomScreenProps, registerRoomUiModule } from '@/features/room/model/RoomUiModule';
import type { RoomReviewContribution } from '@/features/room/review/types';
import type {
  ClientGameModule,
  ClientGameModuleDependencies,
} from '@/games/model/ClientGameModule';
import type { GameModePresentation } from '@/games/model/GameHome';
import type { RoomStateDecoder } from '@/platform/realtime/RoomLink';
import type { RoomLink } from '@/platform/realtime/types';
import type { AudioService } from '@/services/infra/AudioService';

type BoundRoomScreenProps<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
> = GameRoomScreenProps<TGameType> & {
  readonly session: RoomLink<TState, TCommand>;
  readonly review: RoomReviewContribution<TState>;
};

interface ClientGameModuleDefinitionBase<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
> {
  readonly gameType: TGameType;
  /**
   * The game's Home presentation (`home.ts`): its name in page titles (「${displayName}设置」) and
   * where its creation entry lives, which a new room's configuration goes back to.
   */
  readonly home: GameModePresentation;
  readonly stateCodec: RoomStateDecoder<TState>;
  readonly navigation: GameNavigationDefinition<TGameType>;
  /**
   * Lobby configuration page, bound to the room session. Schema-driven games build it through
   * the definer; a game with its own flow (werewolf: board picker → roles → rules) ignores the
   * definer and returns its own page.
   */
  readonly config: (
    define: GameConfigDefiner<TGameType, TState, TCommand>,
  ) => GameConfigScreen<TState, TCommand>;
  /** The guide page; receives the session for games whose guide reads the room. */
  readonly GuideScreen: ComponentType<{ readonly session: RoomLink<TState, TCommand> }>;
  /**
   * The game's assistant content (title, greeting, the viewer's context, quick questions): the
   * shared assistant bubble then shows over every page while the viewer is seated in its room.
   * Its route must be declared in the engine registry (`/api/games/<game>/assistant`).
   */
  readonly assistant?: GameAssistant<TState, unknown>;
  /** The game's review: the room renders exactly this one. */
  readonly review: RoomReviewContribution<TState>;
  readonly isUserSeated: (state: TState, userId: string) => boolean;
  readonly canSyncProfile?: (state: TState, userId: string) => boolean;
  readonly canSwitchAccount: (state: TState) => boolean;
}

/**
 * A game with narration declares `audio`: its player is created once per module from the page's
 * audio service, and its room screen also receives that player.
 */
export type ClientGameModuleDefinition<
  TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
  TAudio = undefined,
> = ClientGameModuleDefinitionBase<TGameType, TState, TCommand> &
  (
    | {
        readonly RoomScreen: ComponentType<BoundRoomScreenProps<TGameType, TState, TCommand>>;
        readonly audio?: undefined;
      }
    | {
        readonly RoomScreen: ComponentType<
          BoundRoomScreenProps<TGameType, TState, TCommand> & { readonly audio: TAudio }
        >;
        readonly audio: { readonly create: (audioService: AudioService) => TAudio };
      }
  );

/**
 * What a game's configuration page shows of its Home presentation: its name, and where a new room's
 * configuration goes back to when it was opened without history.
 */
export function gameConfigFrame(home: GameModePresentation): GameConfigScreenFrame {
  return { displayName: home.displayName, createParentPath: gameConfigCreateParentPath(home) };
}

/** Assembles one session-based client game module from its game-owned parts. */
export function defineClientGameModule<
  const TGameType extends GameType,
  TState extends BaseGameState<TGameType>,
  TCommand extends object,
  TAudio = undefined,
>(
  definition: ClientGameModuleDefinition<TGameType, TState, TCommand, TAudio>,
): (dependencies: ClientGameModuleDependencies) => ClientGameModule<TGameType> {
  return ({ roomLinks, audioService }) => {
    // The command-erased session dispatches any command object: the room-account capability's
    // commands are a subset of every game's public command union by engine construction.
    const session = roomLinks.create<TState, object>(definition.stateCodec);
    const roomAccount = createLinkRoomAccountCapability<TGameType, TState>({
      gameType: definition.gameType,
      link: session,
      isUserSeated: definition.isUserSeated,
      canSyncProfile: definition.canSyncProfile,
      canSwitchAccount: definition.canSwitchAccount,
    });
    const ConfigScreen = definition.config(
      createGameConfigDefiner(definition.gameType, gameConfigFrame(definition.home)),
    );
    function BoundConfigScreen() {
      return createElement(ConfigScreen, { session });
    }
    function BoundRoomConfigDialog(dialog: GameConfigDialog) {
      return createElement(ConfigScreen, { session, dialog });
    }
    const GuideScreen = definition.GuideScreen;
    function BoundGuideScreen() {
      return createElement(GuideScreen, { session });
    }
    const { assistant } = definition;
    const assistantOverlay =
      assistant === undefined
        ? null
        : function BoundAssistantOverlay() {
            const room = useRoomLinkSnapshot(session);
            return createElement(AssistantOverlay<TState, unknown>, {
              gameType: definition.gameType,
              session,
              room,
              assistant,
            });
          };
    const { review } = definition;
    let roomScreen: ComponentType<GameRoomScreenProps<TGameType>>;
    if (definition.audio === undefined) {
      const { RoomScreen } = definition;
      roomScreen = function BoundRoomScreen(props: GameRoomScreenProps<TGameType>) {
        return createElement(RoomScreen, { ...props, session, review });
      };
    } else {
      const { RoomScreen } = definition;
      const audio = definition.audio.create(audioService);
      roomScreen = function BoundRoomScreen(props: GameRoomScreenProps<TGameType>) {
        return createElement(RoomScreen, { ...props, session, review, audio });
      };
    }
    return {
      ...registerRoomUiModule({ gameType: definition.gameType, roomScreen }),
      navigation: bindGameNavigation(definition.navigation, {
        config: BoundConfigScreen,
        guide: BoundGuideScreen,
      }),
      roomAccount,
      roomConfigDialog: BoundRoomConfigDialog,
      assistantOverlay,
    };
  };
}
