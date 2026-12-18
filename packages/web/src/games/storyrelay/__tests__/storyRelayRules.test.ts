/**
 * Story Relay rules copy contract: writing is untimed and collection follows the shared settle
 * countdown, both stated from the engine constant.
 */

import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import { collectRuleTexts } from '@/test-utils/gameRulesText';

import { STORY_RELAY_RULES } from '../rules';

describe('STORY_RELAY_RULES', () => {
  it('states untimed writing and the shared countdown, with no writing time limit left', () => {
    const texts = collectRuleTexts(STORY_RELAY_RULES).join('\n');
    expect(texts).toContain('写作不限时');
    expect(texts).toContain(`全员准备后 ${SETTLE_COUNTDOWN_MS / 1000} 秒自动收稿`);
    expect(texts).toContain('倒计时结束后不再接受修改');
    expect(texts).not.toContain('或到时');
    expect(texts).not.toContain('时间结束');
  });
});
