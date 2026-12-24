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

import ballot from '@/assets/journal/ballot.webp';
import book from '@/assets/journal/book.webp';
import eye from '@/assets/journal/eye.webp';
import flag from '@/assets/journal/flag.svg';
import shield from '@/assets/journal/shield.webp';

/** At most this many quick questions show. */
export const AVALON_QUICK_QUESTION_COUNT = 6;

const AVALON_PHASE_QUESTIONS: Readonly<Record<AvalonPhaseKind, readonly string[]>> = {
  lobby: ['阿瓦隆基本规则？', '好坏两方怎么获胜？', '各角色能看到什么？'],
  viewing: ['我的身份能做什么？', '看完身份注意什么？'],
  night: ['夜里的信息怎么用？', '第一轮怎么发言？'],
  nominate: ['队长该怎么组队？', '组队要不要带自己？', '首轮组队有啥讲究？'],
  vote: ['该投赞成还是反对？', '连续否决会怎样？', '怎么从投票看身份？'],
  voteResult: ['怎么从投票找坏人？', '否决后下任怎么组？'],
  quest: ['任务牌该怎么出？', '一张失败说明什么？'],
  questResult: ['怎么从任务推身份？', '任务失败该怀疑谁？'],
  lady: ['湖中仙女该查谁？', '查验结果该公开吗？', '被查的人能信吗？'],
  assassin: ['刺杀时好人做什么？', '怎么判断谁是梅林？'],
  ended: ['这局关键转折在哪？', '下局怎么打得更好？'],
};

const illustratedPhases: readonly [AvalonPhaseKind, string][] = [
  ['lobby', book],
  ['viewing', shield],
  ['night', eye],
  ['nominate', flag],
  ['vote', ballot],
  ['voteResult', ballot],
  ['quest', flag],
  ['questResult', flag],
  ['lady', eye],
  ['assassin', shield],
  ['ended', book],
];

export const avalonQuestionArt = new Map(
  illustratedPhases.flatMap(([phase, art]) =>
    AVALON_PHASE_QUESTIONS[phase].map((question) => [question, art] as const),
  ),
);

const AVALON_ROLE_QUESTIONS: Readonly<Record<AvalonRoleId, readonly string[]>> = {
  merlin: ['怎么暗示又不暴露？', '梅林怎么躲过刺杀？'],
  percival: ['梅林莫甘娜怎么分？', '怎么保护梅林？'],
  loyalServant: ['忠臣怎么找出坏人？', '忠臣投票该看什么？'],
  morgana: ['怎么冒充梅林？', '怎么骗过派西维尔？'],
  assassin: ['刺客平时怎么隐藏？', '刺客怎么锁定梅林？'],
  mordred: ['怎么利用梅林盲区？', '我该不该带队？'],
  oberon: ['不认识队友怎么玩？', '怎么让队友认出我？'],
  minion: ['爪牙怎么配合队友？', '爪牙任务牌怎么出？'],
};

/** The phase's questions, then the viewer's role questions once roles are dealt. */
export function generateAvalonQuickQuestions(context: AvalonAssistantContext): string[] {
  const roleQuestions = context.myRole === null ? [] : AVALON_ROLE_QUESTIONS[context.myRole];
  return [...AVALON_PHASE_QUESTIONS[context.phase], ...roleQuestions].slice(
    0,
    AVALON_QUICK_QUESTION_COUNT,
  );
}
