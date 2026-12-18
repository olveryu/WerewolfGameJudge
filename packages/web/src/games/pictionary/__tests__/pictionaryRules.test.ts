/**
 * Pictionary rules copy contract: the supported player range and the settle countdown come from
 * the engine constants that decide them.
 */

import {
  PICTIONARY_MAX_PLAYERS,
  PICTIONARY_MIN_PLAYERS,
} from '@game-judge/game-engine/games/pictionary/public';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import { collectRuleTexts } from '@/test-utils/gameRulesText';

import { PICTIONARY_RULES } from '../rules';

describe('PICTIONARY_RULES', () => {
  it('renders the player range from the engine constants', () => {
    const texts = collectRuleTexts(PICTIONARY_RULES);
    expect(texts).toContain(
      `一人一道开场题，最后一起看答案。支持 ${PICTIONARY_MIN_PLAYERS} 至 ${PICTIONARY_MAX_PLAYERS} 人，游戏棒数等于玩家人数。作答不限时，全员完成编辑后 ${SETTLE_COUNTDOWN_MS / 1000} 秒自动收稿，全部收齐后继续。`,
    );
  });

  it('states untimed answering and the shared countdown, with no answering time limit left', () => {
    const texts = collectRuleTexts(PICTIONARY_RULES).join('\n');
    expect(texts).toContain(`全员完成后 ${SETTLE_COUNTDOWN_MS / 1000} 秒收稿`);
    expect(texts).toContain('倒计时结束后不再接受修改');
    expect(texts).not.toContain('到时');
    expect(texts).not.toContain('各段时长');
  });
});
