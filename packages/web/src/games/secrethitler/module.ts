/** 秘密希特勒 client module, on the shared room infrastructure. */
import {
  getSecrethitlerUserSeat,
  projectSecrethitlerStateForUser,
  SECRETHITLER_CONFIG_SCHEMA,
  SECRETHITLER_STATE_CODEC,
  type SecrethitlerCommand,
  type SecrethitlerView,
} from '@game-judge/game-engine/games/secrethitler/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import type { GameConfigDefiner } from '@/features/room/config/createGameConfigScreen';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';

import { secrethitlerRoomImages } from './assets/revealArt';
import { secrethitlerAssistant } from './assistant/secrethitlerAssistant';
import { SecrethitlerAudioPlayer } from './audio/secrethitlerAudioRuntime';
import { SecrethitlerLineup } from './components/SecrethitlerLineup';
import { secrethitlerHome } from './home';
import {
  parseSecrethitlerConfigRouteParams,
  secrethitlerGameNavigation,
} from './navigation/secrethitlerGameNavigation';
import { secrethitlerReview } from './review/secrethitlerReview';
import { getSecrethitlerRoomCommandFailureMessage } from './room/secrethitlerRoomCommandFailureMessage';
import { SecrethitlerRoomScreen } from './room/SecrethitlerRoomScreen';
import { SECRETHITLER_RULES } from './rules';

/** Declares the shared configuration page for this game's room session. */
export const defineSecrethitlerConfig = (
  define: GameConfigDefiner<'secrethitler', SecrethitlerView, SecrethitlerCommand>,
) =>
  define({
    schema: SECRETHITLER_CONFIG_SCHEMA,
    roomImages: secrethitlerRoomImages,
    parseRouteParams: parseSecrethitlerConfigRouteParams,
    readConfig: (state) => (state.phase.kind === 'lobby' ? state.config : null),
    buildUpdateCommand: (config) => ({ type: 'secrethitler.config.update', config }),
    getFailureMessage: getSecrethitlerRoomCommandFailureMessage,
    creationLabel: '创建秘密希特勒房间',
    Extra: SecrethitlerLineup,
  });

export const createSecrethitlerClientModule = defineClientGameModule<
  'secrethitler',
  SecrethitlerView,
  SecrethitlerCommand,
  SecrethitlerAudioPlayer
>({
  gameType: 'secrethitler',
  home: secrethitlerHome.mode,
  stateCodec: roomViewDecoder(SECRETHITLER_STATE_CODEC, projectSecrethitlerStateForUser),
  navigation: secrethitlerGameNavigation,
  RoomScreen: SecrethitlerRoomScreen,
  config: defineSecrethitlerConfig,
  GuideScreen: createRulesGuideScreen(SECRETHITLER_RULES),
  assistant: secrethitlerAssistant,
  review: secrethitlerReview,
  isUserSeated: (state, userId) => getSecrethitlerUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase.kind === 'lobby',
  audio: { create: (audioService) => new SecrethitlerAudioPlayer(audioService) },
});
