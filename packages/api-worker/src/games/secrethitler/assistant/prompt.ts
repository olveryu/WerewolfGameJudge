/**
 * Secret Hitler assistant prompts, built only on the Worker: the rules prompt for the table size
 * plus the viewer's own context. Secret Hitler has free chat only.
 */

import {
  getSecrethitlerPolicyPower,
  getSecrethitlerRoleCounts,
  type SecrethitlerAssistantAsk,
  type SecrethitlerAssistantContext,
  type SecrethitlerPhaseKind,
} from '@game-judge/game-engine/games/secrethitler/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import {
  ASSISTANT_CHAT_MAX_TOKENS,
  type AssistantTurn,
  assistantViewerLine,
} from '../../../features/assistant/assistantRoute';

const FASCIST_POLICY_NUMBERS = [1, 2, 3, 4, 5, 6] as const;

const RULES_PROMPT = `你是秘密希特勒游戏助手。职责：规则解答、策略建议。

规则要点：
- 自由派与法西斯（含希特勒）对抗；自由派施行 5 张自由派政策或处决希特勒获胜；法西斯施行 6 张法西斯政策，或 3 张法西斯政策后希特勒当选总理获胜
- 总统提名总理，全员公开投票；连续 3 次选举失败，牌堆顶政策自动施行
- 总统摸 3 弃 1，总理 2 选 1 施行；5 张法西斯政策后解锁否决权
- 法西斯政策会给总统特殊权力（调查、预览、特别选举、处决）

回答原则：
- 简洁中文，默认简短回答，适当使用 **加粗** 与 - 列表
- 只依据下方玩家视角的信息作答，不把推测说成确定的事实`;

const PHASE_TEXT: Readonly<Record<SecrethitlerPhaseKind, string>> = {
  lobby: '等待开始',
  viewing: '查看身份',
  night: '夜晚互认',
  election: '总统提名总理',
  voting: '组阁投票',
  legislativePresident: '总统弃牌',
  legislativeChancellor: '总理施行',
  vetoResponse: '否决回应',
  publicResult: '结果公布',
  executive: '总统行使权力',
  investigationResult: '调查结果',
  ended: '本局结束',
};

const IDENTITY_TEXT = { liberal: '自由派', fascist: '法西斯', hitler: '希特勒' } as const;
const POLICY_TEXT = { liberal: '自由派', fascist: '法西斯' } as const;
const POWER_TEXT = {
  investigate: '调查身份',
  policyPeek: '预览政策',
  specialElection: '特别选举',
  execute: '处决',
} as const;

function renderBoard(playerCount: number): string[] {
  const counts = getSecrethitlerRoleCounts(playerCount);
  const powers = FASCIST_POLICY_NUMBERS.map((number) => {
    const power = getSecrethitlerPolicyPower(playerCount, number);
    return `第${number}张${power === null ? '无权力' : POWER_TEXT[power]}`;
  });
  return [
    `- 本局身份: 自由派 ${counts.liberal}、法西斯 ${counts.fascist}、希特勒 1`,
    `- 法西斯政策权力: ${powers.join('，')}`,
  ];
}

function renderContext(context: SecrethitlerAssistantContext): string {
  const lines = [
    '## 当前游戏状态（玩家视角）',
    '',
    `- 阶段: ${PHASE_TEXT[context.phase]}`,
    assistantViewerLine(context.mySeat),
    `- 总玩家数: ${context.playerCount} 人`,
    ...renderBoard(context.playerCount),
  ];
  if (context.myIdentity !== null) lines.push(`- 我的身份: ${IDENTITY_TEXT[context.myIdentity]}`);
  lines.push(`- 存活座位: ${context.livingSeats.map(formatSeat).join('、')}`);
  if (context.presidentSeat !== null) lines.push(`- 总统: ${formatSeat(context.presidentSeat)}`);
  if (context.chancellorSeat !== null) lines.push(`- 总理: ${formatSeat(context.chancellorSeat)}`);
  lines.push(
    `- 已施行: 自由派 ${context.liberalPolicies} 张、法西斯 ${context.fascistPolicies} 张`,
    `- 选举失败计数: ${context.electionTracker}`,
    `- 否决权: ${context.vetoUnlocked ? '已解锁' : '未解锁'}`,
  );
  if (context.myHand !== null) {
    lines.push(`- 我手里的政策: ${context.myHand.map((policy) => POLICY_TEXT[policy]).join('、')}`);
  }
  if (context.policyPreview !== null) {
    const preview = context.policyPreview.map((policy) => POLICY_TEXT[policy]);
    lines.push(`- 我预览到的牌堆顶: ${preview.join('、')}`);
  }
  for (const known of context.knownFascists) {
    lines.push(`- 我认出的同伴: ${formatSeat(known.seat)} 是${IDENTITY_TEXT[known.identity]}`);
  }
  if (context.myInvestigation !== null) {
    const { targetSeat, faction } = context.myInvestigation;
    lines.push(`- 我的调查结果: ${formatSeat(targetSeat)} 是${POLICY_TEXT[faction]}`);
  }
  if (context.winner !== null) lines.push(`- 结果: ${POLICY_TEXT[context.winner]}获胜`);
  return lines.join('\n');
}

export function buildSecrethitlerSystemPrompt(context: SecrethitlerAssistantContext): string {
  return `${RULES_PROMPT}\n\n${renderContext(context)}`;
}

export function buildSecrethitlerTurn(ask: SecrethitlerAssistantAsk): AssistantTurn {
  return { text: ask.text, maxTokens: ASSISTANT_CHAT_MAX_TOKENS };
}
