/**
 * Drawbluff rules copy contract: drawing, fake answers and votes all settle on the shared
 * countdown, stated from the engine constant, and a duplicate answer is refused when marked done.
 */

import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import { collectRuleTexts } from '@/test-utils/gameRulesText';

import { DRAWBLUFF_RULES } from '../rules';

describe('DRAWBLUFF_RULES', () => {
  it('states one countdown for drawing, answers and votes, and when changes close', () => {
    const texts = collectRuleTexts(DRAWBLUFF_RULES).join('\n');
    const seconds = SETTLE_COUNTDOWN_MS / 1000;
    expect(texts).toContain(`全员完成后 ${seconds} 秒交画`);
    expect(texts).toContain(`全员完成后 ${seconds} 秒进入选择`);
    expect(texts).toContain(`全员投完后 ${seconds} 秒自动揭晓`);
    expect(texts).toContain('重复时会被拒');
    expect(texts).toContain('倒计时结束后不再接受修改');
  });
});
