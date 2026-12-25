/** DrawGuess client registration over shared session, navigation, and room infrastructure. */

import {
  decodeDrawingDelta,
  DRAWGUESS_CONFIG_SCHEMA,
  DRAWGUESS_STATE_CODEC,
  type DrawGuessPublicCommand,
  type DrawGuessView,
  getDrawGuessUserSeat,
  projectDrawGuessStateForUser,
} from '@game-judge/game-engine/games/drawguess/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';

import { drawguessAssistant } from './assistant';
import { drawGuessHome } from './home';
import {
  drawGuessGameNavigation,
  parseDrawGuessConfigRouteParams,
} from './navigation/drawGuessGameNavigation';
import { drawGuessReview } from './review/drawGuessReview';
import { getDrawGuessRoomCommandFailureMessage } from './room/drawGuessRoomCommandFailureMessage';
import { DrawGuessRoomScreen } from './room/DrawGuessRoomScreen';
import { DRAWGUESS_RULES } from './rules';
import { DrawGuessConfigEstimate } from './screens/DrawGuessConfigEstimate';

export const createDrawGuessClientModule = defineClientGameModule<
  'drawguess',
  DrawGuessView,
  DrawGuessPublicCommand
>({
  gameType: 'drawguess',
  assistant: drawguessAssistant,
  home: drawGuessHome.mode,
  stateCodec: roomViewDecoder(DRAWGUESS_STATE_CODEC, projectDrawGuessStateForUser, {
    decode: decodeDrawingDelta,
    watch: (view) => view.phase.kind === 'drawing',
  }),
  navigation: drawGuessGameNavigation,
  RoomScreen: DrawGuessRoomScreen,
  config: (define) =>
    define({
      schema: DRAWGUESS_CONFIG_SCHEMA,
      roomImages: null,
      flow: DRAWGUESS_RULES.quickStart.flow,
      parseRouteParams: parseDrawGuessConfigRouteParams,
      readConfig: (state) => (state.phase.kind === 'lobby' ? state.config : null),
      buildUpdateCommand: (config) => ({ type: 'drawguess.config.update', config }),
      getFailureMessage: getDrawGuessRoomCommandFailureMessage,
      creationLabel: '创建你画我猜房间',
      Extra: DrawGuessConfigEstimate,
    }),
  GuideScreen: createRulesGuideScreen(DRAWGUESS_RULES),
  review: drawGuessReview,
  isUserSeated: (state, userId) => getDrawGuessUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase.kind === 'lobby',
});
