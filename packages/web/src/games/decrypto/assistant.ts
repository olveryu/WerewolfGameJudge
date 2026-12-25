import {
  DECRYPTO_ASSISTANT_PHASES,
  type DecryptoView,
  getDecryptoUserSeat,
} from '@game-judge/game-engine/games/decrypto/public';

import lock from '@/assets/journal/lock.webp';
import quill from '@/assets/journal/quill.webp';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const decryptoAssistant = createRulesAssistant<DecryptoView>({
  title: '解码战助手',
  greeting: '可以问我线索限制、解码和拦截',
  phaseLabel: (state) =>
    DECRYPTO_ASSISTANT_PHASES[
      state.phase.kind === 'playing' ? state.phase.game.step : state.phase.kind
    ],
  getUserSeat: getDecryptoUserSeat,
  questions: [
    question('decrypto-action', '线索有哪些限制？', quill),
    question('decrypto-rules', '怎样算拦截成功？', lock),
  ],
  shouldPulse: (state) => state.phase.kind !== 'lobby',
});
