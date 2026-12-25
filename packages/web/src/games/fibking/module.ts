/** FibKing client module over the shared session, navigation, and room shell. */

import {
  FIB_CONFIG_SCHEMA,
  FIB_STATE_CODEC,
  type FibPublicCommand,
  type FibState,
  getFibUserSeat,
} from '@game-judge/game-engine/games/fibking/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';

import { fibRoomImages } from './assets/revealArt';
import { fibkingAssistant } from './assistant';
import { FibLineup } from './components/FibLineup';
import { fibHome } from './home';
import { fibGameNavigation, parseFibConfigRouteParams } from './navigation/fibGameNavigation';
import { fibReview } from './review/fibReview';
import { getFibRoomCommandFailureMessage } from './room/fibRoomCommandFailureMessage';
import { FibRoomScreen } from './room/FibRoomScreen';
import { FIBKING_RULES } from './rules';

export const createFibClientModule = defineClientGameModule<'fibking', FibState, FibPublicCommand>({
  gameType: 'fibking',
  assistant: fibkingAssistant,
  home: fibHome.mode,
  stateCodec: FIB_STATE_CODEC,
  navigation: fibGameNavigation,
  RoomScreen: FibRoomScreen,
  config: (define) =>
    define({
      schema: FIB_CONFIG_SCHEMA,
      roomImages: fibRoomImages,
      Example: FibLineup,
      flow: FIBKING_RULES.quickStart.flow,
      parseRouteParams: parseFibConfigRouteParams,
      readConfig: (state) => (state.phase === 'lobby' ? state.config : null),
      buildUpdateCommand: (config) => ({ type: 'fibking.config.update', config }),
      getFailureMessage: getFibRoomCommandFailureMessage,
      creationLabel: '创建瞎掰王房间',
    }),
  GuideScreen: createRulesGuideScreen(FIBKING_RULES),
  review: fibReview,
  isUserSeated: (state, userId) => getFibUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase === 'lobby',
});
