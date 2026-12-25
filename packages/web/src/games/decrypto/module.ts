/** 解码战 client module, on the shared room infrastructure. */
import {
  DECRYPTO_CONFIG_SCHEMA,
  DECRYPTO_STATE_CODEC,
  type DecryptoCommand,
  type DecryptoView,
  getDecryptoUserSeat,
  projectDecryptoStateForUser,
} from '@game-judge/game-engine/games/decrypto/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';

import { decryptoAssistant } from './assistant';
import { decryptoHome } from './home';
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
  assistant: decryptoAssistant,
  home: decryptoHome.mode,
  stateCodec: roomViewDecoder(DECRYPTO_STATE_CODEC, projectDecryptoStateForUser),
  navigation: decryptoGameNavigation,
  RoomScreen: DecryptoRoomScreen,
  config: (define) =>
    define({
      schema: DECRYPTO_CONFIG_SCHEMA,
      roomImages: null,
      flow: DECRYPTO_RULES.quickStart.flow,
      parseRouteParams: parseDecryptoConfigRouteParams,
      readConfig: (state) => (state.phase.kind === 'lobby' ? state.config : null),
      buildUpdateCommand: (config) => ({ type: 'decrypto.config.update', config }),
      getFailureMessage: getDecryptoRoomCommandFailureMessage,
      creationLabel: '创建解码战房间',
    }),
  GuideScreen: createRulesGuideScreen(DECRYPTO_RULES),
  review: decryptoReview,
  isUserSeated: (state, userId) => getDecryptoUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase.kind === 'lobby',
});
