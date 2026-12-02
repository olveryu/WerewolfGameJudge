/**
 * The single derivation of what one viewer of a Decrypto game should do now: the step bar, the
 * task sentence, who the room is waiting for, which work surface to show and what happens next.
 *
 * Every stage component renders this result; none composes its own sentence. The step order is
 * a presentation rule (decode before intercept, docs/decoding-battle-game-design.md); the engine
 * still accepts both answers in any order.
 */

import {
  DECRYPTO_MAX_ROUNDS,
  type DecryptoCode,
  type DecryptoGame,
  type DecryptoHistoryEntry,
  type DecryptoSubmissions,
  type DecryptoTeam,
  getDecryptoEnding,
} from '@game-judge/game-engine/games/decrypto/public';

export const DECRYPTO_TEAM_NAMES: Readonly<Record<DecryptoTeam, string>> = {
  blue: '蓝队',
  purple: '紫队',
};

export function otherTeam(team: DecryptoTeam): DecryptoTeam {
  return team === 'blue' ? 'purple' : 'blue';
}

export type DecryptoStepStatus = 'done' | 'current' | 'upcoming';

export interface DecryptoTaskStep {
  readonly key: string;
  readonly label: string;
  readonly status: DecryptoStepStatus;
}

/** The surface the stage renders under the task card; `none` is a pure waiting state. */
export type DecryptoTaskWork =
  | { readonly kind: 'clues'; readonly team: DecryptoTeam }
  | { readonly kind: 'decode'; readonly team: DecryptoTeam }
  | { readonly kind: 'intercept'; readonly team: DecryptoTeam }
  | { readonly kind: 'waiting' }
  | { readonly kind: 'reveal' }
  | { readonly kind: 'result'; readonly canContinue: boolean }
  | { readonly kind: 'tiebreakSubmit'; readonly team: DecryptoTeam }
  | { readonly kind: 'tiebreakJudge'; readonly team: DecryptoTeam }
  | { readonly kind: 'tiebreakPublic' }
  | { readonly kind: 'ended' };

export interface DecryptoTask {
  /** Null where the screen has no steps (tiebreak submission, the end). */
  readonly steps: readonly DecryptoTaskStep[] | null;
  /** The small line above the sentence: 「第 2 步 / 共 4 步 · 解码」. */
  readonly eyebrow: string;
  /** The one bold sentence: what this viewer does now, or whom they wait for. */
  readonly sentence: string;
  /** How to do it, or the other team's progress; null when nothing helps. */
  readonly hint: string | null;
  /** The first-time explanation shown at the three approved first encounters only. */
  readonly tip: string | null;
  /** Whom the room waits for, named by seat or team; null when this viewer is the one to act. */
  readonly waitingFor: string | null;
  /** 「下一步：…」 at the bottom of the body; null at the end. */
  readonly next: string | null;
  readonly work: DecryptoTaskWork;
  /** The team whose colours tint the task card. */
  readonly tint: DecryptoTeam | null;
}

export interface DecryptoTaskInput {
  readonly game: DecryptoGame;
  readonly submissions: DecryptoSubmissions | null;
  readonly isEnded: boolean;
  readonly myTeam: DecryptoTeam | null;
  /** The seat this client acts for (its own, or the bot it controls). */
  readonly seat: number | null;
  /** Whether the viewer is the room host, whichever seat they are answering for. */
  readonly isHost: boolean;
}

function seatLabel(seat: number): string {
  return `${seat + 1}号`;
}

export function sameDecryptoCode(left: DecryptoCode | null, right: DecryptoCode | null): boolean {
  return (
    left !== null &&
    right !== null &&
    left[0] === right[0] &&
    left[1] === right[1] &&
    left[2] === right[2]
  );
}

/** The latest revealed round of one team, when it belongs to the current round. */
function latestDecryptoEntry(game: DecryptoGame, team: DecryptoTeam): DecryptoHistoryEntry | null {
  const entry = game.history[team].at(-1);
  return entry !== undefined && entry.round === game.round ? entry : null;
}

/** What one team's revealed round scored: a miscommunication for it, an interception against it. */
export interface DecryptoRoundMarks {
  readonly decodedRight: boolean;
  /** The opposing team intercepted this team's code (never in round 1). */
  readonly intercepted: boolean;
}

function getDecryptoRoundMarks(entry: DecryptoHistoryEntry): DecryptoRoundMarks {
  return {
    decodedRight: sameDecryptoCode(entry.decode, entry.code),
    intercepted: sameDecryptoCode(entry.intercept, entry.code),
  };
}

/** One sentence for what the current round scored, from the revealed history. */
function summarizeDecryptoRound(game: DecryptoGame): string {
  const parts: string[] = [];
  let misses = 0;
  for (const team of ['blue', 'purple'] as const) {
    const entry = latestDecryptoEntry(game, team);
    if (entry === null) continue;
    const marks = getDecryptoRoundMarks(entry);
    if (!marks.decodedRight) misses += 1;
    if (marks.intercepted) parts.push(`${DECRYPTO_TEAM_NAMES[otherTeam(team)]}拦截成功 +1`);
  }
  if (misses === 2) parts.unshift('两队都没解对，各记 1 次误解');
  else
    for (const team of ['blue', 'purple'] as const) {
      const entry = latestDecryptoEntry(game, team);
      if (entry !== null && !getDecryptoRoundMarks(entry).decodedRight)
        parts.unshift(`${DECRYPTO_TEAM_NAMES[team]}没解对，记 1 次误解`);
    }
  if (parts.length > 0) return parts.join('，');
  return game.round === 1 ? '两队都解对了，没有记分' : '两队都解对，也都没被拦截，没有记分';
}

/** The ended headline and its one-sentence reason. */
function describeDecryptoOutcome(game: DecryptoGame): {
  readonly headline: string;
  readonly reason: string;
} {
  const outcome = game.outcome;
  const headline =
    outcome === null
      ? '本局结束'
      : outcome === 'shared'
        ? '平局：双方共同获胜'
        : `${DECRYPTO_TEAM_NAMES[outcome]}获胜`;
  const blueJudged = game.tiebreakJudgements.blue;
  const purpleJudged = game.tiebreakJudgements.purple;
  if (blueJudged !== null && purpleJudged !== null) {
    const blue = blueJudged.filter(Boolean).length;
    const purple = purpleJudged.filter(Boolean).length;
    return {
      headline,
      reason:
        blue === purple
          ? `比分持平，加赛两队都猜对 ${blue} 个`
          : `比分持平，加赛蓝队猜对 ${blue} 个，紫队 ${purple} 个`,
    };
  }
  const triggers: string[] = [];
  for (const team of ['blue', 'purple'] as const) {
    if (game.interceptions[team] >= 2) triggers.push(`${DECRYPTO_TEAM_NAMES[team]}拦截满 2 次`);
    if (game.miscommunications[team] >= 2) triggers.push(`${DECRYPTO_TEAM_NAMES[team]}误解满 2 次`);
  }
  if (triggers.length === 0) triggers.push(`${DECRYPTO_MAX_ROUNDS} 轮打完`);
  // Only a points decision explains itself with the margin; a direct win names its condition.
  if (getDecryptoEnding(game)?.byPoints !== true) return { headline, reason: triggers.join('，') };
  const margin = (team: DecryptoTeam) => game.interceptions[team] - game.miscommunications[team];
  return {
    headline,
    reason: `${triggers.join('，')}；按拦截数减误解数：蓝队 ${margin('blue')}，紫队 ${margin('purple')}`,
  };
}

const ROUND_STEPS = [
  { key: 'clues', label: '写线索' },
  { key: 'decode', label: '解码' },
  { key: 'intercept', label: '拦截' },
  { key: 'reveal', label: '揭晓' },
] as const;

type RoundStepKey = (typeof ROUND_STEPS)[number]['key'];

function roundSteps(
  round: number,
  isDone: (key: RoundStepKey) => boolean,
): readonly DecryptoTaskStep[] {
  const keys = ROUND_STEPS.filter((step) => round > 1 || step.key !== 'intercept');
  let currentAssigned = false;
  return keys.map((step) => {
    if (isDone(step.key)) return { ...step, status: 'done' };
    if (currentAssigned) return { ...step, status: 'upcoming' };
    currentAssigned = true;
    return { ...step, status: 'current' };
  });
}

function eyebrowFor(steps: readonly DecryptoTaskStep[], suffix: string | null): string {
  const currentIndex = steps.findIndex((step) => step.status === 'current');
  const index = currentIndex === -1 ? steps.length - 1 : currentIndex;
  const label = steps[index]?.label ?? '';
  return [`第 ${index + 1} 步 / 共 ${steps.length} 步`, label, suffix]
    .filter((part) => part !== null && part !== '')
    .join(' · ');
}

function teamGuessProgress(
  submissions: DecryptoSubmissions,
  team: DecryptoTeam,
  round: number,
): string {
  const parts = [`解码${submissions[team].decode ? '已交' : '待交'}`];
  if (round > 1) parts.push(`拦截${submissions[team].intercept ? '已交' : '待交'}`);
  return `${DECRYPTO_TEAM_NAMES[team]}：${parts.join(' · ')}`;
}

function missingGuesses(
  submissions: DecryptoSubmissions,
  team: DecryptoTeam,
  round: number,
): string {
  const missing: string[] = [];
  if (!submissions[team].decode) missing.push('解码');
  if (round > 1 && !submissions[team].intercept) missing.push('拦截');
  return missing.join('和');
}

function encryptorName(game: DecryptoGame, team: DecryptoTeam): string {
  const seat = game.encryptors?.[team];
  return seat === undefined
    ? DECRYPTO_TEAM_NAMES[team] + '出题人'
    : `${seatLabel(seat)}（${DECRYPTO_TEAM_NAMES[team]}出题人）`;
}

const NO_SUBMISSIONS: DecryptoSubmissions = {
  blue: { clues: false, decode: false, intercept: false, tiebreak: false },
  purple: { clues: false, decode: false, intercept: false, tiebreak: false },
};

function deriveEncrypt(input: DecryptoTaskInput, submissions: DecryptoSubmissions): DecryptoTask {
  const { game, myTeam, seat } = input;
  const firstRound = game.round === 1;
  if (myTeam === null) {
    const pending = (['blue', 'purple'] as const).filter((team) => !submissions[team].clues);
    const steps = roundSteps(game.round, () => false);
    return {
      steps,
      eyebrow: eyebrowFor(steps, '观战'),
      sentence: `等${pending.map((team) => encryptorName(game, team)).join('和')}写线索`,
      hint: null,
      tip: null,
      waitingFor: pending.map((team) => encryptorName(game, team)).join('、'),
      next: '下一步：两队解码',
      work: { kind: 'waiting' },
      tint: null,
    };
  }
  const opponent = otherTeam(myTeam);
  const isEncryptor = game.encryptors?.[myTeam] === seat;
  const steps = roundSteps(game.round, (key) => key === 'clues' && submissions[myTeam].clues);
  const opponentNote = submissions[opponent].clues
    ? `${DECRYPTO_TEAM_NAMES[opponent]}线索已交`
    : null;
  if (submissions[myTeam].clues) {
    return {
      steps,
      eyebrow: eyebrowFor(steps, isEncryptor ? '你是出题人' : null),
      sentence: `本队线索已交，等${encryptorName(game, opponent)}写线索`,
      hint: null,
      tip: null,
      waitingFor: encryptorName(game, opponent),
      next: isEncryptor ? '下一步：队友解码，你只看不说' : '下一步：根据我方线索解码',
      work: { kind: 'waiting' },
      tint: myTeam,
    };
  }
  if (isEncryptor) {
    return {
      steps,
      eyebrow: eyebrowFor(steps, '你是出题人'),
      sentence: '按密码顺序写 3 条提示，让队友猜出对应的词',
      hint: opponentNote,
      tip: firstRound
        ? '每条提示对应密码里一个号码的词。提示要让队友想到，又别让对方看出是哪个词。'
        : null,
      waitingFor: null,
      next: '下一步：队友解码，你只看不说',
      work: { kind: 'clues', team: myTeam },
      tint: myTeam,
    };
  }
  return {
    steps,
    eyebrow: eyebrowFor(steps, null),
    sentence: `等${encryptorName(game, myTeam)}写线索`,
    hint: opponentNote,
    tip: firstRound ? '出题人会按密码顺序给 3 条提示，你们再根据提示猜出 3 个号码。' : null,
    waitingFor: encryptorName(game, myTeam),
    next: '下一步：根据我方线索解码',
    work: { kind: 'waiting' },
    tint: myTeam,
  };
}

function deriveGuess(input: DecryptoTaskInput, submissions: DecryptoSubmissions): DecryptoTask {
  const { game, myTeam, seat } = input;
  const firstRound = game.round === 1;
  const afterGuess = '下一步：两队都交完后自动揭晓';
  if (myTeam === null) {
    const steps = roundSteps(game.round, (key) => key === 'clues');
    return {
      steps,
      eyebrow: eyebrowFor(steps, '观战'),
      sentence: firstRound ? '两队正在解码' : '两队正在解码和拦截',
      hint: `${teamGuessProgress(submissions, 'blue', game.round)}；${teamGuessProgress(submissions, 'purple', game.round)}`,
      tip: null,
      waitingFor: '蓝队和紫队',
      next: afterGuess,
      work: { kind: 'waiting' },
      tint: null,
    };
  }
  const opponent = otherTeam(myTeam);
  const own = submissions[myTeam];
  const steps = roundSteps(
    game.round,
    (key) =>
      key === 'clues' || (key === 'decode' && own.decode) || (key === 'intercept' && own.intercept),
  );
  const isEncryptor = game.encryptors?.[myTeam] === seat;
  const ownDone = own.decode && (firstRound || own.intercept);
  if (ownDone) {
    return {
      steps,
      eyebrow: eyebrowFor(steps, isEncryptor ? '你是出题人' : null),
      sentence: `本队已交齐，等${DECRYPTO_TEAM_NAMES[opponent]}`,
      hint: `等${DECRYPTO_TEAM_NAMES[opponent]}交${missingGuesses(submissions, opponent, game.round)}`,
      tip: null,
      waitingFor: DECRYPTO_TEAM_NAMES[opponent],
      next: afterGuess,
      work: { kind: 'waiting' },
      tint: myTeam,
    };
  }
  if (isEncryptor) {
    return {
      steps,
      eyebrow: eyebrowFor(steps, '你是出题人'),
      sentence: '你是出题人，这轮不能说话也不能提示；等队友交答案',
      hint: teamGuessProgress(submissions, myTeam, game.round).replace(
        DECRYPTO_TEAM_NAMES[myTeam],
        '本队',
      ),
      tip: null,
      waitingFor: `${DECRYPTO_TEAM_NAMES[myTeam]}队友`,
      next: afterGuess,
      work: { kind: 'waiting' },
      tint: myTeam,
    };
  }
  if (!own.decode) {
    return {
      steps,
      eyebrow: eyebrowFor(steps, null),
      sentence: firstRound ? '根据我方线索猜出本队密码' : '先猜我方密码，再拦截对方',
      hint: '点上面一格，再按下面的号码键',
      tip: firstRound
        ? '每条线索对应我方一个词。按顺序选出 3 个号码；全队商量好再交，只能交一次。'
        : null,
      waitingFor: null,
      next: firstRound ? afterGuess : `下一步：拦截${DECRYPTO_TEAM_NAMES[opponent]}`,
      work: { kind: 'decode', team: myTeam },
      tint: myTeam,
    };
  }
  return {
    steps,
    eyebrow: eyebrowFor(steps, null),
    sentence: `猜${DECRYPTO_TEAM_NAMES[opponent]}的密码（拦截）`,
    hint: `对照${DECRYPTO_TEAM_NAMES[opponent]}以往线索再按号码键`,
    tip:
      game.round === 2
        ? `号码键下面是${DECRYPTO_TEAM_NAMES[opponent]}这个号码以前的线索；3 个号码全猜中，我方记 1 次拦截。`
        : null,
    waitingFor: null,
    next: afterGuess,
    work: { kind: 'intercept', team: opponent },
    tint: opponent,
  };
}

function deriveRevealOrResult(input: DecryptoTaskInput): DecryptoTask {
  const { game, myTeam } = input;
  const steps = roundSteps(game.round, (key) => key !== 'reveal' || game.step === 'continue');
  if (game.step === 'reveal') {
    const active = game.activeTeam ?? 'blue';
    return {
      steps,
      eyebrow: eyebrowFor(steps, null),
      sentence: '正在揭晓：蓝队 → 紫队',
      hint: `现在揭晓${DECRYPTO_TEAM_NAMES[active]}`,
      tip: null,
      waitingFor: null,
      // Whether this round ends the game is unknown until every code is shown, so promise nothing.
      next: '下一步：看本轮结果',
      work: { kind: 'reveal' },
      tint: myTeam,
    };
  }
  const summary = summarizeDecryptoRound(game);
  return {
    steps,
    eyebrow: eyebrowFor(steps, null),
    sentence: summary,
    // The host's line sits over the continue key in the footer; it is not repeated here.
    hint: input.isHost ? null : '等房主进入下一轮',
    tip: game.round === 1 ? '第 1 轮没有拦截，所以只有 3 步。' : null,
    waitingFor: input.isHost ? null : '房主',
    next: `下一步：第 ${game.round + 1} 轮`,
    work: { kind: 'result', canContinue: input.isHost },
    tint: myTeam,
  };
}

function deriveTiebreakSubmit(
  input: DecryptoTaskInput,
  submissions: DecryptoSubmissions,
): DecryptoTask {
  const { game, myTeam } = input;
  const next = '下一步：两队都交完后，房主当众判对错';
  const lastRound = `最后一轮：${summarizeDecryptoRound(game)}`;
  if (myTeam === null)
    return {
      steps: null,
      eyebrow: '加赛 · 观战',
      sentence: '比分持平，两队正在写加赛答案',
      hint: lastRound,
      tip: null,
      waitingFor: (['blue', 'purple'] as const)
        .filter((team) => !submissions[team].tiebreak)
        .map((team) => DECRYPTO_TEAM_NAMES[team])
        .join('和'),
      next,
      work: { kind: 'waiting' },
      tint: null,
    };
  const opponent = otherTeam(myTeam);
  if (submissions[myTeam].tiebreak)
    return {
      steps: null,
      eyebrow: '加赛',
      sentence: `本队加赛答案已交，等${DECRYPTO_TEAM_NAMES[opponent]}`,
      hint: lastRound,
      tip: null,
      waitingFor: DECRYPTO_TEAM_NAMES[opponent],
      next,
      work: { kind: 'waiting' },
      tint: myTeam,
    };
  return {
    steps: null,
    eyebrow: '加赛',
    sentence: `比分持平，加赛：全队商量后写出${DECRYPTO_TEAM_NAMES[opponent]}的 4 个词，只能交一次`,
    hint: submissions[opponent].tiebreak
      ? `${DECRYPTO_TEAM_NAMES[opponent]}答案已交；${lastRound}`
      : lastRound,
    tip: null,
    waitingFor: null,
    next,
    work: { kind: 'tiebreakSubmit', team: myTeam },
    tint: opponent,
  };
}

const JUDGE_ORDER = ['blue', 'purple'] as const;

function deriveTiebreakJudge(input: DecryptoTaskInput): DecryptoTask {
  const { game } = input;
  const pending = JUDGE_ORDER.find((team) => game.tiebreakJudgements[team] === null) ?? 'purple';
  const steps: DecryptoTaskStep[] = [
    ...JUDGE_ORDER.map((team) => ({
      key: `judge-${team}`,
      label: `判${DECRYPTO_TEAM_NAMES[team]}`,
      status:
        game.tiebreakJudgements[team] !== null
          ? ('done' as const)
          : team === pending
            ? ('current' as const)
            : ('upcoming' as const),
    })),
    { key: 'judge-result', label: '出结果', status: 'upcoming' },
  ];
  const index = JUDGE_ORDER.indexOf(pending);
  const target = otherTeam(pending);
  const eyebrow = `加赛 · 第 ${index + 1} 步 / 共 ${steps.length} 步`;
  if (!input.isHost)
    return {
      steps,
      eyebrow,
      sentence: '房主在核对加赛答案（双方答案公开显示）',
      hint: `正在判${DECRYPTO_TEAM_NAMES[pending]}猜${DECRYPTO_TEAM_NAMES[target]}的 4 个词`,
      tip: null,
      waitingFor: '房主',
      next: '下一步：房主判完两队后出结果',
      work: { kind: 'tiebreakPublic' },
      tint: null,
    };
  return {
    steps,
    eyebrow,
    sentence: `点答对的词：${DECRYPTO_TEAM_NAMES[pending]}猜${DECRYPTO_TEAM_NAMES[target]}`,
    hint: '双方答案已公开，大家一起看着判',
    tip: null,
    waitingFor: null,
    next:
      pending === 'blue' ? `下一步：判${DECRYPTO_TEAM_NAMES.purple}的 4 个词` : '下一步：出结果',
    work: { kind: 'tiebreakJudge', team: pending },
    tint: pending,
  };
}

/** Derives the one task of this viewer; every playing and ended cell yields exactly one sentence. */
export function deriveDecryptoTask(input: DecryptoTaskInput): DecryptoTask {
  const { game } = input;
  if (input.isEnded) {
    const { headline, reason } = describeDecryptoOutcome(game);
    return {
      steps: null,
      eyebrow: '本局结束',
      sentence: headline,
      hint: reason,
      tip: null,
      waitingFor: null,
      next: null,
      work: { kind: 'ended' },
      tint: game.outcome === 'blue' || game.outcome === 'purple' ? game.outcome : null,
    };
  }
  const submissions = input.submissions ?? NO_SUBMISSIONS;
  switch (game.step) {
    case 'encrypt':
      return deriveEncrypt(input, submissions);
    case 'guess':
      return deriveGuess(input, submissions);
    case 'reveal':
    case 'continue':
      return deriveRevealOrResult(input);
    case 'tiebreakSubmit':
      return deriveTiebreakSubmit(input, submissions);
    case 'tiebreakJudge':
      return deriveTiebreakJudge(input);
  }
}
