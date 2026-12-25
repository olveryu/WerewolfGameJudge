/**
 * Secret Hitler quick questions: a few for the current phase (the president's and the
 * chancellor's own when the viewer holds that office), then two for the viewer's identity.
 * Pure data and a pure function over the viewer's own assistant context.
 */

import type {
  SecrethitlerAssistantContext,
  SecrethitlerPhaseKind,
  SecrethitlerRole,
} from '@game-judge/game-engine/games/secrethitler/public';

import ballot from '@/assets/journal/ballot.webp';
import book from '@/assets/journal/book.webp';
import eye from '@/assets/journal/eye.webp';
import flag from '@/assets/journal/flag.svg';
import shield from '@/assets/journal/shield.webp';
import speech from '@/assets/journal/speech.webp';
import { type IllustratedQuestion, question } from '@/features/assistant/model/GameAssistant';

/** At most this many quick questions show. */
export const SECRETHITLER_QUICK_QUESTION_COUNT = 6;

const SECRETHITLER_PHASE_QUESTIONS: Readonly<
  Record<SecrethitlerPhaseKind, readonly IllustratedQuestion[]>
> = {
  lobby: [
    question('rules', '秘密希特勒规则？', book),
    question('victory', '两个阵营怎么获胜？', flag),
    question('visibility', '各身份能看到什么？', eye),
  ],
  viewing: [
    question('powers', '我的身份能做什么？', shield),
    question('identity', '看完身份注意什么？', eye),
  ],
  night: [
    question('team', '法西斯怎么配合？', flag),
    question('opening', '第一轮怎么发言？', speech),
  ],
  election: [
    question('nomination', '总统该提名谁？', flag),
    question('failure', '选举失败会怎样？', book),
  ],
  voting: [
    question('vote', '该投赞成还是反对？', ballot),
    question('chaos', '选举三连败会怎样？', book),
  ],
  legislativePresident: [
    question('report', '总统怎么报牌？', speech),
    question('president-bluff', '怎么判断总统说谎？', eye),
  ],
  legislativeChancellor: [
    question('enact', '总理该出哪张政策？', book),
    question('chancellor-bluff', '怎么判断总理说谎？', eye),
  ],
  vetoResponse: [
    question('veto', '否决权何时该用？', shield),
    question('agreement', '总统该同意否决吗？', ballot),
  ],
  publicResult: [
    question('deduce', '怎么从政策推身份？', eye),
    question('leading', '法西斯领先怎么办？', flag),
  ],
  executive: [
    question('power', '行政权该怎么用？', shield),
    question('meaning', '总统用权说明什么？', eye),
  ],
  investigationResult: [
    question('reveal', '调查结果该公开吗？', speech),
    question('truth', '公布的调查能信吗？', eye),
  ],
  ended: [
    question('turning-point', '这局关键转折在哪？', eye),
    question('next', '下局怎么打得更好？', flag),
  ],
};

/** The questions for the viewer holding an office in this phase (they replace the phase's). */
const OFFICE_QUESTIONS: Readonly<
  Partial<
    Record<
      SecrethitlerPhaseKind,
      {
        readonly office: 'president' | 'chancellor';
        readonly questions: readonly IllustratedQuestion[];
      }
    >
  >
> = {
  election: {
    office: 'president',
    questions: [
      question('choose', '我该提名谁当总理？', flag),
      question('exclude', '提名时要避开谁？', shield),
    ],
  },
  legislativePresident: {
    office: 'president',
    questions: [
      question('draw', '抽到两张法西斯呢？', book),
      question('discard', '总统该弃哪张牌？', shield),
    ],
  },
  legislativeChancellor: {
    office: 'chancellor',
    questions: [
      question('receive', '拿到两张法西斯呢？', book),
      question('explain', '施行后怎么解释？', speech),
    ],
  },
  vetoResponse: {
    office: 'president',
    questions: [question('accept', '我该同意否决吗？', ballot)],
  },
  executive: { office: 'president', questions: [question('target', '我该对谁用行政权？', shield)] },
  investigationResult: {
    office: 'president',
    questions: [question('disclose', '调查结果该怎么说？', speech)],
  },
};

const SECRETHITLER_IDENTITY_QUESTIONS: Readonly<
  Record<SecrethitlerRole, readonly IllustratedQuestion[]>
> = {
  liberal: [question('find', '怎么找出法西斯？', eye), question('votes', '投票该看什么？', ballot)],
  fascist: [
    question('protect', '怎么掩护希特勒？', shield),
    question('act', '怎么装成自由派？', speech),
  ],
  hitler: [
    question('pretend', '我怎么装自由派？', speech),
    question('timing', '何时当总理最好？', flag),
  ],
};

function holdsOffice(
  context: SecrethitlerAssistantContext,
  office: 'president' | 'chancellor',
): boolean {
  const seat = office === 'president' ? context.presidentSeat : context.chancellorSeat;
  return seat !== null && seat === context.mySeat;
}

/** The phase's (or the viewer's office's) questions, then the viewer's identity questions. */
export function generateSecrethitlerQuickQuestions(
  context: SecrethitlerAssistantContext,
): IllustratedQuestion[] {
  if (context.mySeat === null && context.phase === 'viewing')
    return [...SECRETHITLER_PHASE_QUESTIONS.lobby];
  const office = OFFICE_QUESTIONS[context.phase];
  const phaseQuestions =
    office !== undefined && holdsOffice(context, office.office)
      ? office.questions
      : SECRETHITLER_PHASE_QUESTIONS[context.phase];
  const identityQuestions =
    context.myIdentity === null ? [] : SECRETHITLER_IDENTITY_QUESTIONS[context.myIdentity];
  return [...phaseQuestions, ...identityQuestions].slice(0, SECRETHITLER_QUICK_QUESTION_COUNT);
}
