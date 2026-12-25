/** 一眼成对 client module, on the shared room infrastructure. */
import {
  getSpotmatchUserSeat,
  projectSpotmatchStateForUser,
  SPOTMATCH_CONFIG_SCHEMA,
  SPOTMATCH_STATE_CODEC,
  type SpotmatchCommand,
  type SpotmatchState,
} from '@game-judge/game-engine/games/spotmatch/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';

import { spotmatchAssistant } from './assistant';
import { SpotmatchExample } from './components/SpotmatchExample';
import { spotmatchHome } from './home';
import { SPOTMATCH_SYMBOLS } from './model/symbols';
import {
  parseSpotmatchConfigRouteParams,
  spotmatchGameNavigation,
} from './navigation/spotmatchGameNavigation';
import { spotmatchReview } from './review/spotmatchReview';
import { getSpotmatchRoomCommandFailureMessage } from './room/spotmatchRoomCommandFailureMessage';
import { SpotmatchRoomScreen } from './room/SpotmatchRoomScreen';
import { SPOTMATCH_RULES } from './rules';

export const createSpotmatchClientModule = defineClientGameModule<
  'spotmatch',
  SpotmatchState,
  SpotmatchCommand
>({
  gameType: 'spotmatch',
  assistant: spotmatchAssistant,
  home: spotmatchHome.mode,
  stateCodec: roomViewDecoder(SPOTMATCH_STATE_CODEC, projectSpotmatchStateForUser),
  navigation: spotmatchGameNavigation,
  RoomScreen: SpotmatchRoomScreen,
  config: (define) =>
    define({
      schema: SPOTMATCH_CONFIG_SCHEMA,
      roomImages: () => SPOTMATCH_SYMBOLS.map((symbol) => symbol.url),
      Example: SpotmatchExample,
      parseRouteParams: parseSpotmatchConfigRouteParams,
      readConfig: (state) => (state.phase.kind === 'lobby' ? state.config : null),
      buildUpdateCommand: (config) => ({ type: 'spotmatch.config.update', config }),
      getFailureMessage: getSpotmatchRoomCommandFailureMessage,
      creationLabel: '创建一眼成对房间',
    }),
  GuideScreen: createRulesGuideScreen(SPOTMATCH_RULES),
  review: spotmatchReview,
  isUserSeated: (state, userId) => getSpotmatchUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase.kind === 'lobby',
});
