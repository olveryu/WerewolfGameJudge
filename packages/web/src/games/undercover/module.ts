/** Undercover client module, on the shared navigation, room session, account and shell contracts. */
import {
  getUndercoverRoleCounts,
  getUndercoverUserSeat,
  isValidUndercoverConfig,
  UNDERCOVER_CONFIG_SCHEMA,
  UNDERCOVER_STATE_CODEC,
  type UndercoverPublicCommand,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';

import { undercoverRoomImages } from './assets/revealArt';
import { undercoverAssistant } from './assistant';
import { UndercoverLineup } from './components/UndercoverLineup';
import { undercoverHome } from './home';
import {
  parseUndercoverConfigRouteParams,
  undercoverGameNavigation,
} from './navigation/undercoverGameNavigation';
import { undercoverReview } from './review/undercoverReview';
import { getUndercoverRoomCommandFailureMessage } from './room/undercoverRoomCommandFailureMessage';
import { UndercoverRoomScreen } from './room/UndercoverRoomScreen';
import { UNDERCOVER_RULES } from './rules';

export const createUndercoverClientModule = defineClientGameModule<
  'undercover',
  UndercoverState,
  UndercoverPublicCommand
>({
  gameType: 'undercover',
  assistant: undercoverAssistant,
  home: undercoverHome.mode,
  stateCodec: UNDERCOVER_STATE_CODEC,
  navigation: undercoverGameNavigation,
  RoomScreen: UndercoverRoomScreen,
  config: (define) =>
    define({
      schema: UNDERCOVER_CONFIG_SCHEMA,
      roomImages: ({ hasBlank }) => undercoverRoomImages(hasBlank),
      parseRouteParams: parseUndercoverConfigRouteParams,
      readConfig: (state) => (state.phase === 'lobby' ? state.config : null),
      buildUpdateCommand: (config) => ({ type: 'undercover.config.update', config }),
      getFailureMessage: getUndercoverRoomCommandFailureMessage,
      creationLabel: '创建谁是卧底房间',
      Extra: UndercoverLineup,
      summary: (config) => {
        if (!isValidUndercoverConfig(config)) return `共 ${config.numberOfPlayers} 人`;
        const counts = getUndercoverRoleCounts(config.numberOfPlayers, config.hasBlank);
        return `平民 ${counts.civilian} 人 · 卧底 ${counts.undercover} 人 · 白板 ${counts.blank} 人`;
      },
    }),
  GuideScreen: createRulesGuideScreen(UNDERCOVER_RULES),
  review: undercoverReview,
  isUserSeated: (state, userId) => getUndercoverUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase === 'lobby',
});
