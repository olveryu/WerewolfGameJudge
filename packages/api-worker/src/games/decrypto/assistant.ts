import {
  DECRYPTO_ASSISTANT_PHASES,
  DECRYPTO_FIRST_INTERCEPT_ROUND,
  DECRYPTO_MARK_LIMIT,
  DECRYPTO_MAX_PLAYERS,
  DECRYPTO_MAX_ROUNDS,
} from '@game-judge/game-engine/games/decrypto/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const decryptoAssistantRoute = createRulesAssistantRoute({
  gameType: 'decrypto',
  name: '解码战',
  phases: DECRYPTO_ASSISTANT_PHASES,
  maxPlayers: DECRYPTO_MAX_PLAYERS,
  rules: `两队各有四个秘密词。出题人按密码顺序写三条线索，不能直接说出秘密词；应用只检查三条非空。双方写完后同时公开。队友先解本队密码，第${DECRYPTO_FIRST_INTERCEPT_ROUND}轮起再拦截对方。出题人不参与解码也不能提示。每项每队只交一次，以首次为准。完整猜中对方密码算拦截成功，猜错本队密码算误解。累计${DECRYPTO_MARK_LIMIT}次拦截胜、同样次数误解负；冲突或${DECRYPTO_MAX_ROUNDS}轮仍未分胜负时先比拦截减误解，再平则加赛猜对手秘密词，房主判定，仍平则共同获胜。`,
});
