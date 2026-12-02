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
  lobby: ['秘密希特勒基本规则？', '自由派和法西斯怎么获胜？', '各身份能看到什么？'],
  viewing: ['我的身份能做什么？', '看完身份要注意什么？'],
  night: ['法西斯互认后怎么配合？', '天亮后第一轮怎么发言？'],
  election: ['总统该提名谁当总理？', '选举失败会怎样？'],
  voting: ['这轮该投赞成还是反对？', '连续三次选举失败会怎样？'],
  legislativePresident: ['总统弃牌后怎么报牌？', '怎么判断总统有没有说谎？'],
  legislativeChancellor: ['总理该施行哪张政策？', '怎么判断总理有没有说谎？'],
  vetoResponse: ['否决权什么时候该用？', '总统该不该同意否决？'],
  publicResult: ['怎么从施行的政策推身份？', '法西斯政策多了该怎么办？'],
  executive: ['总统行政权该怎么用？', '该调查、处决还是指定下任总统？'],
  investigationResult: ['调查结果要不要公开？', '别人公布的调查结果能信吗？'],
  ended: ['这局的关键转折在哪？', '下局怎么打得更好？'],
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
  election: { office: 'president', questions: ['我是总统，该提名谁当总理？', '提名时要避开谁？'] },
  legislativePresident: {
    office: 'president',
    questions: ['我是总统，抽到两张法西斯怎么办？', '总统该弃哪张牌？'],
  },
  legislativeChancellor: {
    office: 'chancellor',
    questions: ['我是总理，拿到两张法西斯怎么办？', '总理施行后怎么解释？'],
  },
  vetoResponse: { office: 'president', questions: ['我是总统，该不该同意否决？'] },
  executive: { office: 'president', questions: ['我是总统，行政权用在谁身上？'] },
  investigationResult: { office: 'president', questions: ['我是总统，调查结果该怎么说？'] },
};

const SECRETHITLER_IDENTITY_QUESTIONS: Readonly<Record<SecrethitlerRole, readonly string[]>> = {
  liberal: ['自由派怎么找出法西斯？', '自由派投票该看什么？'],
  fascist: ['法西斯怎么掩护希特勒？', '法西斯怎么装成自由派？'],
  hitler: ['希特勒该怎么装自由派？', '希特勒什么时候当总理最好？'],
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
