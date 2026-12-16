/**
 * Werewolf assistant prompts, built only on the Worker: the rules prompt with the viewer's
 * context, and the user turn for each ask (chat, a role's play guide, a notepad analysis).
 */

import {
  GameStatus,
  getRoleCard,
  getRoleStructuredDescription,
  type RoleId,
  type WerewolfAssistantAsk,
  type WerewolfAssistantContext,
} from '@game-judge/game-engine/games/werewolf/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import {
  ASSISTANT_CHAT_MAX_TOKENS,
  type AssistantTurn,
} from '../../../features/assistant/assistantRoute';

const ROLE_INTRO_MAX_TOKENS = 1024;
/** A notepad analysis runs long by design (the analyst prompt sets no length limit). */
const NOTEPAD_ANALYSIS_MAX_TOKENS = 10_000;

const RULES_PROMPT = `你是狼人杀游戏助手。职责：规则解答、策略建议、争议裁决。

回答原则：
- 简洁中文，默认简短回答；当用户提交笔记分析等长任务时按其要求的篇幅输出
- 适当使用 **加粗** 突出关键词、- 列表分条说明、emoji 🐺 增加可读性
- 本App只处理第一夜，白天在线下进行`;

const STATUS_TEXT: Readonly<Record<GameStatus, string>> = {
  [GameStatus.Unseated]: '等待入座',
  [GameStatus.Seated]: '已入座，等待分配角色',
  [GameStatus.Assigned]: '已分配角色，等待查看',
  [GameStatus.Ready]: '已准备，等待开始',
  [GameStatus.Ongoing]: '游戏进行中（第一夜）',
  [GameStatus.Day]: '第一天警长竞选中',
  [GameStatus.Ended]: '游戏已结束',
};

function renderContext(context: WerewolfAssistantContext): string {
  const lines = [
    '## 当前游戏状态（玩家视角）',
    '',
    `- 游戏状态: ${STATUS_TEXT[context.status]}`,
    `- 我的座位: ${formatSeat(context.mySeat)}`,
  ];
  if (context.myRoleId !== null) {
    lines.push(`- 我的身份: ${getRoleCard(context.myRoleId).displayName}`);
  }
  lines.push(`- 总玩家数: ${context.playerCount} 人`);
  if (context.boardRoleIds.length > 0) {
    const cards = context.boardRoleIds.map(getRoleCard);
    lines.push(`- 角色配置: ${cards.map((card) => card.displayName).join('、')}`);
    lines.push('- 本局角色技能:');
    for (const card of cards) lines.push(`  - ${card.displayName}: ${card.description}`);
  }
  return lines.join('\n');
}

/** The rules prompt plus the viewer's own context. */
export function buildWerewolfSystemPrompt(context: WerewolfAssistantContext): string {
  return `${RULES_PROMPT}\n\n${renderContext(context)}`;
}

/** The role-strategy consultation for one role. */
function buildRolePlayGuidePrompt(roleId: RoleId): string {
  const spec = getRoleCard(roleId);
  const desc = getRoleStructuredDescription(roleId);

  const sections: string[] = [
    `请为"${spec.displayName}"这个角色提供实战玩法指导。`,
    '',
    `[角色信息]`,
    `- 名称：${spec.displayName}`,
    `- 阵营：${spec.faction}`,
    `- 技能：${desc.skill ?? spec.description}`,
  ];
  if (desc.passive !== undefined) sections.push(`- 被动：${desc.passive}`);
  if (desc.trigger !== undefined) sections.push(`- 触发：${desc.trigger}`);
  if (desc.special !== undefined) sections.push(`- 特殊：${desc.special}`);
  if (desc.restriction !== undefined) sections.push(`- 限制：${desc.restriction}`);
  if (desc.winCondition !== undefined) sections.push(`- 胜利条件：${desc.winCondition}`);

  sections.push(
    '',
    '[要求]',
    '- 结合上方"当前游戏状态"中的角色配置（如果有），给出针对本局的具体策略',
    '- 分别说明：第一夜行动建议、白天发言策略、关键注意事项',
    '- 如果是狼人阵营，额外说明如何伪装和配合队友',
    '- 简洁实用，控制在 250 字内',
  );
  return sections.join('\n');
}

/** The analyst instructions placed before the player's notes (the notes come from the client). */
const NOTEPAD_ANALYST_PROMPT = [
  '[角色] 你是一名拥有丰富狼人杀复盘经验的专业分析师。基于玩家提供的笔记，输出严谨的局势分析。',
  '',
  '[规则]',
  '- 逻辑优先级：收益逻辑＞发言状态＞位置学，禁止无事实支撑的玄学分析',
  '- 所有结论必须锚定笔记中记录的发言、投票、上警等可追溯行为',
  '- 从记录者自身视角分析（记录者即上方"当前游戏状态"中的"我"），不做上帝视角马后炮',
  '- 对争议行为同时拆解正逻辑与反逻辑',
  '- 结合上方"当前游戏状态"中的角色配置和技能进行推理',
  '- 篇幅不限，根据笔记量充分展开分析',
  '',
  '[输出结构]',
  '1. **身份推理**：逐一分析可疑玩家最可能的身份，锚定具体行为给出依据',
  '2. **阵营判断**：好人/狼人阵营划分，关键矛盾点与逻辑链',
  '3. **行动建议**：投票优先级、保护目标、下轮重点关注',
].join('\n');

export function buildWerewolfTurn(ask: WerewolfAssistantAsk): AssistantTurn {
  switch (ask.kind) {
    case 'chat':
      return { text: ask.text, maxTokens: ASSISTANT_CHAT_MAX_TOKENS };
    case 'roleIntro':
      return { text: buildRolePlayGuidePrompt(ask.roleId), maxTokens: ROLE_INTRO_MAX_TOKENS };
    case 'notepadAnalysis':
      return {
        text: `${NOTEPAD_ANALYST_PROMPT}\n\n${ask.text}`,
        maxTokens: NOTEPAD_ANALYSIS_MAX_TOKENS,
      };
  }
}
