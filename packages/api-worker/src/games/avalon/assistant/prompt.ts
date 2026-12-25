/**
 * Avalon assistant prompts, built only on the Worker: the rules prompt for the board in play plus
 * the viewer's own context. Avalon has free chat only, so each turn is the player's text.
 */

import {
  AVALON_BOARDS,
  AVALON_QUESTS_TO_WIN,
  type AvalonAssistantAsk,
  type AvalonAssistantContext,
  type AvalonPhaseKind,
  type AvalonQuestRound,
  getAvalonFailsNeeded,
  getAvalonQuestSize,
  getAvalonRoleDisplayName,
  isAvalonPlayerCount,
} from '@game-judge/game-engine/games/avalon/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import {
  ASSISTANT_CHAT_MAX_TOKENS,
  type AssistantTurn,
  assistantViewerLine,
} from '../../../features/assistant/assistantRoute';

const QUEST_ROUNDS = [1, 2, 3, 4, 5] as const satisfies readonly AvalonQuestRound[];

const RULES_PROMPT = `你是阿瓦隆游戏助手。职责：规则解答、策略建议。

规则要点：
- 好人（梅林、派西维尔、忠臣）与坏人（莫甘娜、刺客、莫德雷德、奥伯伦、爪牙）对抗；先成功 ${AVALON_QUESTS_TO_WIN} 次任务的一方占优，好人三胜后刺客还可刺杀梅林翻盘
- 队长提名队员，全员公开投票；连续否决达上限坏人直接获胜
- 任务牌暗出，好人只能出成功；坏人可出失败
- 梅林看到除莫德雷德外的坏人；派西维尔看到梅林与莫甘娜但分不清；坏人互认（奥伯伦除外）
- 湖仙持有者查验一名玩家阵营，结果只有持有者知道

回答原则：
- 简洁中文，默认简短回答，适当使用 **加粗** 与 - 列表
- 只依据下方玩家视角的信息作答，不猜测其他玩家的真实身份是确定的事实`;

const PHASE_TEXT: Readonly<Record<AvalonPhaseKind, string>> = {
  lobby: '等待开始',
  viewing: '查看身份',
  night: '夜晚互认',
  nominate: '队长组队',
  vote: '组队投票',
  voteResult: '投票结果公布',
  quest: '执行任务',
  questResult: '任务结果公布',
  lady: '湖仙查验',
  assassin: '刺杀梅林',
  ended: '本局结束',
};

const seats = (list: readonly number[]) => list.map(formatSeat).join('、') || '无';

function renderBoard(playerCount: number): string[] {
  if (!isAvalonPlayerCount(playerCount)) {
    throw new Error(`[FAIL-FAST] Unsupported Avalon player count: ${playerCount}`);
  }
  const roles = AVALON_BOARDS[playerCount].map(getAvalonRoleDisplayName);
  const quests = QUEST_ROUNDS.map((round) => {
    const fails = getAvalonFailsNeeded(playerCount, round);
    return `${getAvalonQuestSize(playerCount, round)}人${fails > 1 ? `（需${fails}张失败）` : ''}`;
  });
  return [`- 本局板子: ${roles.join('、')}`, `- 五轮任务人数: ${quests.join(' / ')}`];
}

function renderContext(context: AvalonAssistantContext): string {
  const lines = [
    '## 当前游戏状态（玩家视角）',
    '',
    `- 阶段: ${PHASE_TEXT[context.phase]}`,
    assistantViewerLine(context.mySeat),
    `- 总玩家数: ${context.playerCount} 人`,
    ...renderBoard(context.playerCount),
  ];
  if (context.myRole !== null)
    lines.push(`- 我的身份: ${getAvalonRoleDisplayName(context.myRole)}`);
  if (context.leaderSeat !== null) lines.push(`- 当前队长: ${formatSeat(context.leaderSeat)}`);
  const track = context.questResults.map((result) => (result === 'success' ? '成功' : '失败'));
  lines.push(`- 任务记录: ${track.join('、') || '尚无'}`);
  lines.push(`- 连续否决: ${context.rejectStreak} / ${context.vetoLimit}`);
  if (context.proposedSeats !== null) lines.push(`- 提名队伍: ${seats(context.proposedSeats)}`);
  if (context.teamSeats !== null) lines.push(`- 任务队伍: ${seats(context.teamSeats)}`);
  if (context.evilPeers !== null) lines.push(`- 我认出的坏人同伴: ${seats(context.evilPeers)}`);
  if (context.merlinSees !== null) lines.push(`- 我看到的坏人: ${seats(context.merlinSees)}`);
  if (context.percivalSees !== null) {
    lines.push(`- 我看到的梅林/莫甘娜（分不清）: ${seats(context.percivalSees)}`);
  }
  if (context.ladyHolderSeat !== null)
    lines.push(`- 湖仙持有者: ${formatSeat(context.ladyHolderSeat)}`);
  for (const check of context.ladyChecks) {
    lines.push(
      `- 湖仙记录: ${formatSeat(check.holderSeat)} 查验了 ${formatSeat(check.targetSeat)}`,
    );
  }
  if (context.myLadyResult !== null) {
    const faction = context.myLadyResult.faction === 'good' ? '好人' : '坏人';
    lines.push(`- 我的湖仙结果: ${formatSeat(context.myLadyResult.targetSeat)} 是${faction}`);
  }
  if (context.winner !== null)
    lines.push(`- 结果: ${context.winner === 'good' ? '好人' : '坏人'}获胜`);
  return lines.join('\n');
}

export function buildAvalonSystemPrompt(context: AvalonAssistantContext): string {
  return `${RULES_PROMPT}\n\n${renderContext(context)}`;
}

export function buildAvalonTurn(ask: AvalonAssistantAsk): AssistantTurn {
  return { text: ask.text, maxTokens: ASSISTANT_CHAT_MAX_TOKENS };
}
