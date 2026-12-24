/**
 * Avalon rules copy contract: every number in the rules comes from the engine
 * constants and board data that decide it. The board description is
 * recomputed here from AVALON_BOARDS independently of the rules helper, so a
 * helper bug fails the test.
 */

import { getAvalonRoleDisplayName } from '@game-judge/game-engine/games/avalon/public';
import {
  AVALON_BOARDS,
  AVALON_DEFAULT_VETO_LIMIT,
  AVALON_DOUBLE_FAIL_QUEST_ROUND,
  AVALON_DOUBLE_FAILS_NEEDED,
  AVALON_FOURTH_QUEST_DOUBLE_FAIL_MIN_PLAYERS,
  AVALON_LADY_MIN_PLAYERS,
  AVALON_LADY_ROUNDS,
  AVALON_MAX_PLAYERS,
  AVALON_MIN_PLAYERS,
  AVALON_PLAYER_COUNTS,
  AVALON_QUEST_COUNT,
  AVALON_QUEST_ROUNDS,
  AVALON_QUESTS_TO_WIN,
  AVALON_ROLES,
  AVALON_VETO_LIMIT_MAX,
  AVALON_VETO_LIMIT_MIN,
  type AvalonRoleId,
  getAvalonQuestSize,
  isAvalonEvilRole,
} from '@game-judge/game-engine/games/avalon/public';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import { collectRuleTexts } from '@/test-utils/gameRulesText';

import { AVALON_RULES } from '../rules';

function expectedBoardDescription(): string {
  const countRole = (roles: readonly AvalonRoleId[], role: AvalonRoleId): number =>
    roles.filter((candidate) => candidate === role).length;
  const formatRole = (role: AvalonRoleId, count: number): string => {
    const name = getAvalonRoleDisplayName(role);
    return role === 'loyalServant' || count > 1 ? `${name} ×${count}` : name;
  };
  const parts: string[] = [];
  let base: readonly AvalonRoleId[] | null = null;
  for (const playerCount of AVALON_PLAYER_COUNTS) {
    const roles = AVALON_BOARDS[playerCount];
    if (base === null) {
      base = roles;
      const seen: AvalonRoleId[] = [];
      for (const role of roles) {
        if (!seen.includes(role)) seen.push(role);
      }
      const side = (evil: boolean): string =>
        seen
          .filter((role) => isAvalonEvilRole(role) === evil)
          .map((role) => formatRole(role, countRole(roles, role)))
          .join('、');
      parts.push(`${playerCount} 人：${side(false)} vs ${side(true)}`);
    } else {
      const baseRoles: readonly AvalonRoleId[] = base;
      const loyal = `忠臣 ×${countRole(roles, 'loyalServant')}`;
      const extras = AVALON_ROLES.filter(
        (role) => !baseRoles.includes(role) && roles.includes(role),
      ).map((role) => getAvalonRoleDisplayName(role));
      if (extras.length === 0) parts.push(`${playerCount} 人：${loyal}`);
      else if (extras.length === 1)
        parts.push(`${playerCount} 人：${loyal}，加${extras.join('、')}`);
      else parts.push(`${playerCount} 人：${loyal}，${extras.join('与')}全上`);
    }
  }
  return parts.map((part) => part.replace('：', '')).join('');
}

describe('AVALON_RULES', () => {
  it('renders quest, vote, board, and lady numbers from the engine constants', () => {
    const texts = collectRuleTexts(AVALON_RULES);
    const settleSeconds = SETTLE_COUNTDOWN_MS / 1000;
    expect(texts).toContain(
      `${AVALON_MIN_PLAYERS}–${AVALON_MAX_PLAYERS} 人身份推理：玩家轮流组队，最多执行 ${AVALON_QUEST_COUNT} 轮任务。好人先完成 ${AVALON_QUESTS_TO_WIN} 个任务，还要保护梅林不被刺中才获胜；坏人让 ${AVALON_QUESTS_TO_WIN} 个任务失败或刺中梅林即可获胜。`,
    );
    expect(texts).toContain(
      `全员对队伍投票，可改票。全员投完武装 ${settleSeconds} 秒倒计时、到期自动结算：赞成多于反对则通过，否则否决（含平票）。每轮最多组队 ${AVALON_VETO_LIMIT_MIN}–${AVALON_VETO_LIMIT_MAX} 次（建房时设置，默认 ${AVALON_DEFAULT_VETO_LIMIT}）。最后一次组队自动通过，不再投票。公投模式同时亮票，暗投模式只公布赞成 / 反对数量。`,
    );
    expect(texts).toContain(
      `好人只能出成功，坏人可出成功或失败。出完可改牌；全员出完后倒计时 ${settleSeconds} 秒，自动洗混亮牌，只公布成功 / 失败数量，不揭晓出牌人。`,
    );
    for (const count of AVALON_PLAYER_COUNTS) {
      const mission = AVALON_RULES.sections
        .flatMap((section) => section.items)
        .find((item) => item.title === `${count} 人局 · 任务人数`);
      expect(mission?.description).toEqual({
        track: AVALON_QUEST_ROUNDS.map((round) => `${getAvalonQuestSize(count, round)} 人`),
        note:
          count >= AVALON_FOURTH_QUEST_DOUBLE_FAIL_MIN_PLAYERS
            ? `第 ${AVALON_DOUBLE_FAIL_QUEST_ROUND} 轮至少 ${AVALON_DOUBLE_FAILS_NEEDED} 张失败牌才失败，其余轮次 1 张就失败。`
            : '每轮有 1 张失败牌就失败。',
      });
    }
    expect(texts).toContain(`${AVALON_PLAYER_COUNTS.length} 张固定板子`);
    expect(texts).toContain(expectedBoardDescription());
    expect(texts).toContain(`湖中仙女（${AVALON_LADY_MIN_PLAYERS}–${AVALON_MAX_PLAYERS} 人局）`);
    expect(texts).toContain(
      `这是一枚令牌，开局交给首任组队者右手边的玩家。第 ${AVALON_LADY_ROUNDS.join('、')} 轮任务结算后，若还要继续做任务，才进行查验。持有人选一名从未持有令牌的其他玩家，私下只看阵营，不看角色。查验后，令牌交给被查验者。`,
    );
    expect(texts).toContain(
      `好人拿下 ${AVALON_QUESTS_TO_WIN} 个任务后进入刺杀：坏人线下口头商量，刺客在 App 内点选一名玩家指认（除自己外任意座位），二次确认后结算。指认出梅林坏人翻盘，否则好人获胜。`,
    );
  });
});
