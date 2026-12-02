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

/** At most this many quick questions show. */
export const SECRETHITLER_QUICK_QUESTION_COUNT = 6;

const SECRETHITLER_PHASE_QUESTIONS: Readonly<Record<SecrethitlerPhaseKind, readonly string[]>> = {
  lobby: ['秘密希特勒规则？', '两个阵营怎么获胜？', '各身份能看到什么？'],
  viewing: ['我的身份能做什么？', '看完身份注意什么？'],
  night: ['法西斯怎么配合？', '第一轮怎么发言？'],
  election: ['总统该提名谁？', '选举失败会怎样？'],
  voting: ['该投赞成还是反对？', '选举三连败会怎样？'],
  legislativePresident: ['总统怎么报牌？', '怎么判断总统说谎？'],
  legislativeChancellor: ['总理该出哪张政策？', '怎么判断总理说谎？'],
  vetoResponse: ['否决权何时该用？', '总统该同意否决吗？'],
  publicResult: ['怎么从政策推身份？', '法西斯领先怎么办？'],
  executive: ['行政权该怎么用？', '总统用权说明什么？'],
  investigationResult: ['调查结果该公开吗？', '公布的调查能信吗？'],
  ended: ['这局关键转折在哪？', '下局怎么打得更好？'],
};

/** The questions for the viewer holding an office in this phase (they replace the phase's). */
const OFFICE_QUESTIONS: Readonly<
  Partial<
    Record<
      SecrethitlerPhaseKind,
      { readonly office: 'president' | 'chancellor'; readonly questions: readonly string[] }
    >
  >
> = {
  election: { office: 'president', questions: ['我该提名谁当总理？', '提名时要避开谁？'] },
  legislativePresident: {
    office: 'president',
    questions: ['抽到两张法西斯呢？', '总统该弃哪张牌？'],
  },
  legislativeChancellor: {
    office: 'chancellor',
    questions: ['拿到两张法西斯呢？', '施行后怎么解释？'],
  },
  vetoResponse: { office: 'president', questions: ['我该同意否决吗？'] },
  executive: { office: 'president', questions: ['我该对谁用行政权？'] },
  investigationResult: { office: 'president', questions: ['调查结果该怎么说？'] },
};

const SECRETHITLER_IDENTITY_QUESTIONS: Readonly<Record<SecrethitlerRole, readonly string[]>> = {
  liberal: ['怎么找出法西斯？', '投票该看什么？'],
  fascist: ['怎么掩护希特勒？', '怎么装成自由派？'],
  hitler: ['我怎么装自由派？', '何时当总理最好？'],
};

function holdsOffice(
  context: SecrethitlerAssistantContext,
  office: 'president' | 'chancellor',
): boolean {
  const seat = office === 'president' ? context.presidentSeat : context.chancellorSeat;
  return seat === context.mySeat;
}

/** The phase's (or the viewer's office's) questions, then the viewer's identity questions. */
export function generateSecrethitlerQuickQuestions(
  context: SecrethitlerAssistantContext,
): string[] {
  const office = OFFICE_QUESTIONS[context.phase];
  const phaseQuestions =
    office !== undefined && holdsOffice(context, office.office)
      ? office.questions
      : SECRETHITLER_PHASE_QUESTIONS[context.phase];
  const identityQuestions =
    context.myIdentity === null ? [] : SECRETHITLER_IDENTITY_QUESTIONS[context.myIdentity];
  return [...phaseQuestions, ...identityQuestions].slice(0, SECRETHITLER_QUICK_QUESTION_COUNT);
}
