/**
 * Avalon quick questions: a few for the current phase, then two for the viewer's own role.
 * Pure data and a pure function over the viewer's own assistant context, so a question never
 * names a role the viewer has not been shown.
 */

import type {
  AvalonAssistantContext,
  AvalonPhaseKind,
  AvalonRoleId,
} from '@game-judge/game-engine/games/avalon/public';

/** At most this many quick questions show. */
export const AVALON_QUICK_QUESTION_COUNT = 6;

const AVALON_PHASE_QUESTIONS: Readonly<Record<AvalonPhaseKind, readonly string[]>> = {
  lobby: ['阿瓦隆基本规则？', '好人和坏人怎么获胜？', '各角色都能看到什么？'],
  viewing: ['我的身份能做什么？', '看完身份要注意什么？'],
  night: ['夜里看到的信息怎么用？', '天亮后第一轮怎么发言？'],
  nominate: ['队长该怎么组队？', '组队时要不要带上自己？', '第一轮组队有什么讲究？'],
  vote: ['这轮该投赞成还是反对？', '连续否决会怎样？', '怎么从投票看身份？'],
  voteResult: ['怎么从这次投票找坏人？', '否决之后下一任队长怎么办？'],
  quest: ['任务牌该怎么出？', '一张失败牌说明什么？'],
  questResult: ['怎么从任务结果推身份？', '任务失败后该怀疑谁？'],
  lady: ['湖中仙女该查谁？', '查验结果要不要公开？', '被查的人能信吗？'],
  assassin: ['刺杀阶段好人该做什么？', '怎么判断谁是梅林？'],
  ended: ['这局的关键转折在哪？', '下局怎么打得更好？'],
};

const AVALON_ROLE_QUESTIONS: Readonly<Record<AvalonRoleId, readonly string[]>> = {
  merlin: ['我是梅林，怎么暗示又不暴露？', '梅林怎么躲过刺杀？'],
  percival: ['派西维尔怎么分辨梅林和莫甘娜？', '派西维尔怎么保护梅林？'],
  loyalServant: ['忠臣怎么找出坏人？', '忠臣投票该看什么？'],
  morgana: ['莫甘娜怎么冒充梅林？', '莫甘娜怎么骗过派西维尔？'],
  assassin: ['刺客平时怎么隐藏自己？', '刺客怎么锁定梅林？'],
  mordred: ['莫德雷德怎么利用梅林看不到自己？', '莫德雷德该不该带队？'],
  oberon: ['奥伯伦不认识队友怎么玩？', '奥伯伦怎么让队友认出自己？'],
  minion: ['爪牙怎么配合队友？', '爪牙任务牌该怎么出？'],
};

/** The phase's questions, then the viewer's role questions once roles are dealt. */
export function generateAvalonQuickQuestions(context: AvalonAssistantContext): string[] {
  const roleQuestions = context.myRole === null ? [] : AVALON_ROLE_QUESTIONS[context.myRole];
  return [...AVALON_PHASE_QUESTIONS[context.phase], ...roleQuestions].slice(
    0,
    AVALON_QUICK_QUESTION_COUNT,
  );
}
