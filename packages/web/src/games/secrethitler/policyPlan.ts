import {
  getSecrethitlerPolicyPower,
  SECRETHITLER_CHANCELLOR_HAND_SIZE,
  SECRETHITLER_FASCIST_POLICIES_TO_WIN,
  SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES,
  SECRETHITLER_LIBERAL_POLICIES_TO_WIN,
  SECRETHITLER_MAX_PLAYERS,
  SECRETHITLER_MIN_PLAYERS,
  SECRETHITLER_POLICY_PEEK_COUNT,
  SECRETHITLER_VETO_FASCIST_POLICIES,
  type SecrethitlerPolicy,
  type SecrethitlerPower,
} from '@game-judge/game-engine/games/secrethitler/public';

import type { RuleItem } from '@/components/GameRules';
import { formatChineseCount } from '@/utils/formatChineseNumeral';
import { formatRange } from '@/utils/formatRange';

import { SECRETHITLER_POWER_COPY } from './room/secrethitlerPresentation';

export const POLICY_LABELS = { liberal: '自由派', fascist: '法西斯' } as const;
const POLICY_LIMITS = {
  liberal: SECRETHITLER_LIBERAL_POLICIES_TO_WIN,
  fascist: SECRETHITLER_FASCIST_POLICIES_TO_WIN,
} as const;
export const CHAOS_RULE = '混乱自动施行政策时不触发总统权力，但仍计入政策数，照常判定胜负。';
export const VETO_OUTCOMES = [
  ['总统同意', '弃置全部手牌，选举失败次数加一。'],
  ['总统拒绝', '总理必须施行其中一张，本届不能再提否决。'],
] as const;
export const VETO_RULE = [
  [
    '解锁否决权',
    `法西斯政策达到${formatChineseCount(SECRETHITLER_VETO_FASCIST_POLICIES)}项后，总理可提议否决手上的${formatChineseCount(SECRETHITLER_CHANCELLOR_HAND_SIZE)}张政策。`,
  ],
  ...VETO_OUTCOMES,
] as const;

export const ELECTION_RULE = `法西斯政策达到 ${SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES} 张后，希特勒一旦当选总理，法西斯阵营立即获胜，不再立法。`;
export const LIBERAL_RULE = `自由派政策不触发总统权力，每张都计入进度，第 ${POLICY_LIMITS.liberal} 张让自由派立即获胜。`;

function powerInstructions(power: SecrethitlerPower, ...steps: [string, ...string[]]) {
  return { title: SECRETHITLER_POWER_COPY[power], steps };
}

const POWERS = {
  investigate: powerInstructions(
    'investigate',
    '总统选择一名从未被调查过的其他存活玩家。',
    '只有总统能看到对方阵营，不能区分希特勒和普通法西斯。',
  ),
  policyPeek: powerInstructions(
    'policyPeek',
    `总统私下查看牌堆顶的 ${SECRETHITLER_POLICY_PEEK_COUNT} 张政策。`,
    '只能看，不能弃牌或调换顺序。看完后照常轮换总统。',
  ),
  specialElection: powerInstructions(
    'specialElection',
    '总统指定一名其他存活玩家，临时担任下一届总统。',
    '临时总统提名总理，全体存活玩家照常投票。',
    '这一届结束后，回到发起特别选举的总统的下一位存活玩家继续轮转。',
  ),
  execute: powerInstructions(
    'execute',
    '总统选择一名其他存活玩家出局。出局者不再投票或担任政府职务。',
    '若处决希特勒，自由派立即获胜；否则不公开出局者身份，游戏继续。',
  ),
};

/** Public effects for each printed space, independent of who holds a policy. */
export function policyPlan(playerCount: number, kind: SecrethitlerPolicy) {
  const limit = POLICY_LIMITS[kind];
  const label = POLICY_LABELS[kind];
  return Array.from({ length: limit }, (_, index) => {
    const number = index + 1;
    const power = kind === 'fascist' ? getSecrethitlerPolicyPower(playerCount, number) : null;
    const wins = number === limit;
    const focus = wins
      ? `${label}阵营立即获胜`
      : power === null
        ? '没有总统权力'
        : SECRETHITLER_POWER_COPY[power];
    const instructions =
      power === null
        ? [
            wins
              ? '游戏结束，不再进行下一届选举。'
              : `本格只累计政策，达到 ${limit} 张时${label}阵营获胜。`,
          ]
        : [...POWERS[power].steps];
    if (kind === 'fascist') {
      if (number === SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES)
        instructions.push(ELECTION_RULE);
      if (number === SECRETHITLER_VETO_FASCIST_POLICIES)
        instructions.push(...VETO_RULE.map(([label, value]) => `${label}：${value}`));
    }
    return { number, power, wins, focus, instructions };
  });
}

/** Condense adjacent table sizes only when the engine assigns the same powers. */
export function policyGuideRows(): RuleItem[] {
  const groups: { first: number; last: number; plan: ReturnType<typeof policyPlan> }[] = [];
  for (let count = SECRETHITLER_MIN_PLAYERS; count <= SECRETHITLER_MAX_PLAYERS; count++) {
    const plan = policyPlan(count, 'fascist');
    const previous = groups.at(-1);
    if (previous && plan.every(({ power }, i) => power === previous.plan[i]?.power)) {
      previous.last = count;
    } else {
      groups.push({ first: count, last: count, plan });
    }
  }
  return groups.map(({ first, last, plan }) => ({
    icon: 'layers-outline',
    title: `${first === last ? `${first} 人` : formatRange(first, last, '人')}局`,
    description: { track: plan.map(({ focus }) => focus) },
  }));
}

/** Full instructions for each distinct presidential power. */
export const POWER_RULES: readonly RuleItem[] = Object.values(POWERS).map(({ title, steps }) => ({
  icon: 'flash-outline',
  title,
  description: { steps },
}));
