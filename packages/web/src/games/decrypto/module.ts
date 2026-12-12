/** 解码战 client module, on the shared room infrastructure. */
import {
  DECRYPTO_CONFIG_SCHEMA,
  DECRYPTO_VIEW_CODEC,
  type DecryptoCommand,
  type DecryptoView,
  getDecryptoUserSeat,
} from '@game-judge/game-engine/games/decrypto/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { describeAdultWordsSetting } from '@/features/room/model/RoomGameSetting';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';

import {
  decryptoGameNavigation,
  parseDecryptoConfigRouteParams,
} from './navigation/decryptoGameNavigation';
import { decryptoReview } from './review/decryptoReview';
import { getDecryptoRoomCommandFailureMessage } from './room/decryptoRoomCommandFailureMessage';
import { DecryptoRoomScreen } from './room/DecryptoRoomScreen';
import { DECRYPTO_RULES } from './rules';

export const createDecryptoClientModule = defineClientGameModule<
  'decrypto',
  DecryptoView,
  DecryptoCommand
>({
  gameType: 'decrypto',
  displayName: '解码战',
  stateCodec: DECRYPTO_VIEW_CODEC,
  navigation: decryptoGameNavigation,
  RoomScreen: DecryptoRoomScreen,
  config: (define) =>
    define({
      schema: DECRYPTO_CONFIG_SCHEMA,
      parseRouteParams: parseDecryptoConfigRouteParams,
      readConfig: (state) => (state.phase.kind === 'lobby' ? state.config : null),
      buildUpdateCommand: (config) => ({ type: 'decrypto.config.update', config }),
      summary: (config) => `共 ${config.numberOfPlayers} 人 · ${describeAdultWordsSetting(config)}`,
      getFailureMessage: getDecryptoRoomCommandFailureMessage,
      creationLabel: '创建解码战房间',
    }),
  GuideScreen: createRulesGuideScreen(DECRYPTO_RULES),
  review: decryptoReview,
  isUserSeated: (state, userId) => getDecryptoUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase.kind === 'lobby',
});
