/** Pictionary client registration over shared session, navigation, and room infrastructure. */

import {
  getPictionaryUserSeat,
  PICTIONARY_CONFIG_SCHEMA,
  PICTIONARY_VIEW_CODEC,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { isRelayFieldVisible } from '@/features/room/model/RoomGameSetting';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';

import { pictionaryAssistant } from './assistant';
import { pictionaryHome } from './home';
import {
  parsePictionaryConfigRouteParams,
  pictionaryGameNavigation,
} from './navigation/pictionaryGameNavigation';
import { pictionaryReview } from './review/pictionaryReview';
import { getPictionaryRoomCommandFailureMessage } from './room/pictionaryRoomCommandFailureMessage';
import { PictionaryRoomScreen } from './room/PictionaryRoomScreen';
import { PICTIONARY_RULES } from './rules';

export const createPictionaryClientModule = defineClientGameModule<
  'pictionary',
  PictionaryState,
  PictionaryPublicCommand
>({
  gameType: 'pictionary',
  assistant: pictionaryAssistant,
  home: pictionaryHome.mode,
  stateCodec: PICTIONARY_VIEW_CODEC,
  navigation: pictionaryGameNavigation,
  RoomScreen: PictionaryRoomScreen,
  config: (define) =>
    define({
      schema: PICTIONARY_CONFIG_SCHEMA,
      roomImages: null,
      flow: PICTIONARY_RULES.quickStart.flow,
      isFieldVisible: isRelayFieldVisible,
      parseRouteParams: parsePictionaryConfigRouteParams,
      readConfig: (state) => (state.phase === 'lobby' ? state.config : null),
      buildUpdateCommand: (config) => ({ type: 'pictionary.config.update', config }),
      getFailureMessage: getPictionaryRoomCommandFailureMessage,
      creationLabel: '创建画画接龙房间',
    }),
  GuideScreen: createRulesGuideScreen(PICTIONARY_RULES),
  review: pictionaryReview,
  isUserSeated: (state, userId) => getPictionaryUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase === 'lobby',
});
