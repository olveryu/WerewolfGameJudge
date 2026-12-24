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
import speech from '@/assets/journal/speech.webp';
import { type IllustratedQuestion, question } from '@/features/assistant/model/GameAssistant';

/** At most this many quick questions show. */
export const AVALON_QUICK_QUESTION_COUNT = 6;

const AVALON_PHASE_QUESTIONS: Record<AvalonPhaseKind, readonly IllustratedQuestion[]> = {
  lobby: [
    question('rules', '阿瓦隆基本规则？', book),
    question('victory', '好坏两方怎么获胜？', flag),
    question('visibility', '各角色能看到什么？', eye),
  ],
  viewing: [
    question('abilities', '我的身份能做什么？', shield),
    question('identity', '看完身份注意什么？', book),
  ],
  night: [
    question('night-info', '夜里的信息怎么用？', eye),
    question('opening', '第一轮怎么发言？', speech),
  ],
  nominate: [
    question('lead', '队长该怎么组队？', flag),
    question('include-self', '组队要不要带自己？', shield),
    question('first-team', '首轮组队有啥讲究？', book),
  ],
  vote: [
    question('vote', '该投赞成还是反对？', ballot),
    question('reject-limit', '连续否决会怎样？', book),
    question('vote-read', '怎么从投票看身份？', eye),
  ],
  voteResult: [
    question('vote-result', '怎么从投票找坏人？', ballot),
    question('next-leader', '否决后下任怎么组？', flag),
  ],
  quest: [
    question('quest-play', '任务牌该怎么出？', book),
    question('single-failure', '一张失败说明什么？', eye),
  ],
  questResult: [
    question('quest-read', '怎么从任务推身份？', eye),
    question('suspects', '任务失败该怀疑谁？', speech),
  ],
  lady: [
    question('inspect', '湖中仙女该查谁？', eye),
    question('disclose', '查验结果该公开吗？', speech),
    question('trust', '被查的人能信吗？', shield),
  ],
  assassin: [
    question('defend', '刺杀时好人做什么？', shield),
    question('find-merlin', '怎么判断谁是梅林？', eye),
  ],
  ended: [
    question('turning-point', '这局关键转折在哪？', book),
    question('next-game', '下局怎么打得更好？', speech),
  ],
};

const AVALON_ROLE_QUESTIONS: Record<AvalonRoleId, readonly IllustratedQuestion[]> = {
  merlin: [
    question('hint', '怎么暗示又不暴露？', speech),
    question('survive', '梅林怎么躲过刺杀？', shield),
  ],
  percival: [
    question('distinguish', '梅林莫甘娜怎么分？', eye),
    question('protect', '怎么保护梅林？', shield),
  ],
  loyalServant: [
    question('deduce', '忠臣怎么找出坏人？', eye),
    question('loyal-vote', '忠臣投票该看什么？', ballot),
  ],
  morgana: [
    question('imitate', '怎么冒充梅林？', speech),
    question('deceive', '怎么骗过派西维尔？', eye),
  ],
  assassin: [
    question('hide', '刺客平时怎么隐藏？', shield),
    question('target', '刺客怎么锁定梅林？', eye),
  ],
  mordred: [
    question('blind-spot', '怎么利用梅林盲区？', eye),
    question('take-lead', '我该不该带队？', flag),
  ],
  oberon: [
    question('unknown-allies', '不认识队友怎么玩？', book),
    question('signal', '怎么让队友认出我？', speech),
  ],
  minion: [
    question('coordinate', '爪牙怎么配合队友？', speech),
    question('minion-play', '爪牙任务牌怎么出？', book),
  ],
};

/** The phase's questions, then the viewer's role questions once roles are dealt. */
export function generateAvalonQuickQuestions(
  context: AvalonAssistantContext,
): IllustratedQuestion[] {
  if (context.mySeat === null && context.phase === 'viewing')
    return [...AVALON_PHASE_QUESTIONS.lobby];
  const roleQuestions = context.myRole === null ? [] : AVALON_ROLE_QUESTIONS[context.myRole];
  return [...AVALON_PHASE_QUESTIONS[context.phase], ...roleQuestions].slice(
    0,
    AVALON_QUICK_QUESTION_COUNT,
  );
}
