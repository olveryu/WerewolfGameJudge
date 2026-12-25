/** 猜猜我是谁 client module, on the shared room infrastructure. */
import {
  FOREHEAD_CONFIG_SCHEMA,
  FOREHEAD_STATE_CODEC,
  type ForeheadCommand,
  type ForeheadView,
  getForeheadUserSeat,
  projectForeheadStateForUser,
} from '@game-judge/game-engine/games/forehead/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import type { GameConfigDefiner } from '@/features/room/config/createGameConfigScreen';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';

import { foreheadAssistant } from './assistant';
import { FOREHEAD_THEME_PICTURES } from './components/foreheadThemePictures';
import { foreheadHome } from './home';
import { getForeheadThemeArt } from './model/cardArt';
import { countForeheadThemes } from './model/themes';
import {
  foreheadGameNavigation,
  parseForeheadConfigRouteParams,
} from './navigation/foreheadGameNavigation';
import { foreheadReview } from './review/foreheadReview';
import { getForeheadRoomCommandFailureMessage } from './room/foreheadRoomCommandFailureMessage';
import { ForeheadRoomScreen } from './room/ForeheadRoomScreen';
import { FOREHEAD_RULES } from './rules';

/** Declares the shared configuration page for this game's room session. */
export const defineForeheadConfig = (
  define: GameConfigDefiner<'forehead', ForeheadView, ForeheadCommand>,
) =>
  define({
    schema: FOREHEAD_CONFIG_SCHEMA,
    roomImages: ({ themes }) => themes.flatMap(getForeheadThemeArt),
    parseRouteParams: parseForeheadConfigRouteParams,
    readConfig: (state) => (state.phase.kind === 'lobby' ? state.config : null),
    getEditScope: (state) => state.gameSequence,
    buildUpdateCommand: (config, state) => ({
      type: 'forehead.config.update',
      gameSequence: state.gameSequence,
      expectedPhase: 'lobby',
      config,
    }),
    getFailureMessage: getForeheadRoomCommandFailureMessage,
    creationLabel: '创建猜猜我是谁房间',
    summary: ({ numberOfPlayers, themes }) =>
      `共 ${numberOfPlayers} 人 · ${countForeheadThemes(themes)}`,
    optionPictures: { themes: FOREHEAD_THEME_PICTURES },
  });

export const createForeheadClientModule = defineClientGameModule<
  'forehead',
  ForeheadView,
  ForeheadCommand
>({
  gameType: 'forehead',
  assistant: foreheadAssistant,
  home: foreheadHome.mode,
  stateCodec: roomViewDecoder(FOREHEAD_STATE_CODEC, projectForeheadStateForUser),
  navigation: foreheadGameNavigation,
  RoomScreen: ForeheadRoomScreen,
  config: defineForeheadConfig,
  GuideScreen: createRulesGuideScreen(FOREHEAD_RULES),
  review: foreheadReview,
  isUserSeated: (state, userId) => getForeheadUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase.kind === 'lobby',
});
