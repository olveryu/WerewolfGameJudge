/** 画里有话 client module, on the shared room infrastructure. */
import {
  DRAWBLUFF_CONFIG_SCHEMA,
  DRAWBLUFF_STATE_CODEC,
  type DrawbluffCommand,
  type DrawbluffView,
  getDrawbluffUserSeat,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import type { GameConfigDefiner } from '@/features/room/config/createGameConfigScreen';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';

import { drawbluffAssistant } from './assistant';
import { drawbluffHome } from './home';
import {
  drawbluffGameNavigation,
  parseDrawbluffConfigRouteParams,
} from './navigation/drawbluffGameNavigation';
import { drawbluffReview } from './review/drawbluffReview';
import { getDrawbluffRoomCommandFailureMessage } from './room/drawbluffRoomCommandFailureMessage';
import { DrawbluffRoomScreen } from './room/DrawbluffRoomScreen';
import { DRAWBLUFF_RULES } from './rules';

/** Declares the shared configuration page for this game's room session. */
export const defineDrawbluffConfig = (
  define: GameConfigDefiner<'drawbluff', DrawbluffView, DrawbluffCommand>,
) =>
  define({
    schema: DRAWBLUFF_CONFIG_SCHEMA,
    roomImages: null,
    flow: DRAWBLUFF_RULES.quickStart.flow,
    parseRouteParams: parseDrawbluffConfigRouteParams,
    readConfig: (state) => (state.phase.kind === 'lobby' ? state.config : null),
    buildUpdateCommand: (config) => ({ type: 'drawbluff.config.update', config }),
    getFailureMessage: getDrawbluffRoomCommandFailureMessage,
    creationLabel: '创建画里有话房间',
  });

export const createDrawbluffClientModule = defineClientGameModule<
  'drawbluff',
  DrawbluffView,
  DrawbluffCommand
>({
  gameType: 'drawbluff',
  assistant: drawbluffAssistant,
  home: drawbluffHome.mode,
  stateCodec: roomViewDecoder(DRAWBLUFF_STATE_CODEC, projectDrawbluffStateForUser),
  navigation: drawbluffGameNavigation,
  RoomScreen: DrawbluffRoomScreen,
  config: defineDrawbluffConfig,
  GuideScreen: createRulesGuideScreen(DRAWBLUFF_RULES),
  review: drawbluffReview,
  isUserSeated: (state, userId) => getDrawbluffUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase.kind === 'lobby',
});
