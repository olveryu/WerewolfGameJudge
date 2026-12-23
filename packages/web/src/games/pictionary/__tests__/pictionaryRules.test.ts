/**
 * Pictionary rules copy contract: the supported player range comes from the
 * engine constants that decide it.
 */

import {
  PICTIONARY_MAX_PLAYERS,
  PICTIONARY_MIN_PLAYERS,
} from '@game-judge/game-engine/games/pictionary/public';

import { collectRuleTexts } from '@/test-utils/gameRulesText';

import { PICTIONARY_RULES } from '../rules';

describe('PICTIONARY_RULES', () => {
  it('renders the player range from the engine constants', () => {
    const texts = collectRuleTexts(PICTIONARY_RULES);
    expect(texts).toContain(
      `一人一道开场题，最后一起看答案。支持 ${PICTIONARY_MIN_PLAYERS} 至 ${PICTIONARY_MAX_PLAYERS} 人，游戏棒数等于玩家人数。每棒不限时，点「完成编辑」提交，全员提交后倒计时 5 秒。`,
    );
  });
});
