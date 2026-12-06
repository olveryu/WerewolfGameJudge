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

import {
  parseUndercoverConfigRouteParams,
  undercoverGameNavigation,
} from './navigation/undercoverGameNavigation';
import { undercoverReview } from './review/undercoverReview';
import { getUndercoverRoomCommandFailureMessage } from './room/undercoverRoomCommandFailureMessage';
import { UndercoverRoomScreen } from './room/UndercoverRoomScreen';
import { UNDERCOVER_RULES } from './rules';
import {
  UndercoverCategoryField,
  useUndercoverConfigSubmitGate,
} from './screens/UndercoverCategoryField';

export const createUndercoverClientModule = defineClientGameModule<
  'undercover',
  UndercoverState,
  UndercoverPublicCommand
>({
  gameType: 'undercover',
  displayName: '谁是卧底',
  stateCodec: UNDERCOVER_STATE_CODEC,
  navigation: undercoverGameNavigation,
  RoomScreen: UndercoverRoomScreen,
  config: (define) =>
    define({
      schema: UNDERCOVER_CONFIG_SCHEMA,
      parseRouteParams: parseUndercoverConfigRouteParams,
      readConfig: (state) => (state.phase === 'lobby' ? state.config : null),
      buildUpdateCommand: (config) => ({ type: 'undercover.config.update', config }),
      getFailureMessage: getUndercoverRoomCommandFailureMessage,
      creationLabel: '创建谁是卧底房间',
      summary: (config) => {
        if (!isValidUndercoverConfig(config)) return `共 ${config.numberOfPlayers} 人`;
        const counts = getUndercoverRoleCounts(config.numberOfPlayers, config.hasBlank);
        return `平民 ${counts.civilian} 人 · 卧底 ${counts.undercover} 人 · 白板 ${counts.blank} 人`;
      },
      fieldRenderers: { category: UndercoverCategoryField },
      useSubmitGate: useUndercoverConfigSubmitGate,
    }),
  GuideScreen: createRulesGuideScreen(UNDERCOVER_RULES),
  review: undercoverReview,
  isUserSeated: (state, userId) => getUndercoverUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase === 'lobby',
});
