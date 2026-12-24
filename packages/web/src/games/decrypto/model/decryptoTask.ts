/**
 * The single derivation of what one viewer of a Decrypto game should do now: the step bar, the
 * task sentence, who the room is waiting for, which work surface to show and what happens next.
 *
 * Every stage component renders this result; none composes its own sentence. The step order is
 * a presentation rule (decode before intercept, docs/decoding-battle-game-design.md); the engine
 * still accepts both answers in any order.
 */

import {
  DECRYPTO_CODE_LENGTH,
  DECRYPTO_CODES,
  DECRYPTO_MARK_LIMIT,
  DECRYPTO_MAX_ROUNDS,
  DECRYPTO_TEAMS,
  type DecryptoCode,
  type DecryptoEncryptors,
  type DecryptoGame,
  type DecryptoHistoryEntry,
  type DecryptoKeywords,
  type DecryptoSubmissions,
  type DecryptoTeam,
  getDecryptoEnding,
} from '@game-judge/game-engine/games/decrypto/public';

import type { ReadingFacts } from '@/components/ReadingRows';
import type { TeamTone } from '@/theme/colors';

export const DECRYPTO_TEAM_NAMES: Readonly<Record<DecryptoTeam, string>> = {
  blue: '蓝队',
  purple: '紫队',
};

/** Each team's tone: the colour every team-coloured surface of the game draws it in. */
export const DECRYPTO_TEAM_TONES: Readonly<Record<DecryptoTeam, TeamTone>> = {
  blue: 'teamA',
  purple: 'teamB',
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

/** One of the four code numbers (1–4): a code digit, a keyword's place and a board column. */
export type DecryptoCodeNumber = (typeof DECRYPTO_CODES)[number];

/**
 * Checks a code digit at the boundary: `DecryptoCode` is three plain numbers, so the range is a
 * runtime fact, not a type.
 */
export function toCodeNumber(value: number, round: number): DecryptoCodeNumber {
  const match = DECRYPTO_CODES.find((code) => code === value);
  if (match === undefined)
    throw new Error(`[FAIL-FAST] Decrypto code number ${value} in round ${round}`);
  return match;
}

/** The keyword a number stands for (number 1 is the first word). */
export function decryptoKeywordFor(words: DecryptoKeywords, number: DecryptoCodeNumber): string {
  const word = words[number - 1];
  if (word === undefined) throw new Error(`[FAIL-FAST] Decrypto keyword ${number} missing`);
  return word;
}

/**
 * Whether one team has handed in every answer of the guess step: its decode, and from round 2 its
 * interception. The one predicate behind the task sentences, the seat badges, the status strip
 * and the spectator team cards.
 */
export function isDecryptoGuessDone(
  submissions: DecryptoSubmissions,
  team: DecryptoTeam,
  round: number,
): boolean {
  return submissions[team].decode && (round === 1 || submissions[team].intercept);
}

/** The capsule before the task sentence: who this viewer is in this step. */
export interface DecryptoTaskRole {
  /** Capsule text: 出题人 / 蓝队 / 拦截紫队 / 观战 / 加赛. */
  readonly label: string;
  /** The team whose colours the capsule takes; null draws it neutral. */
  readonly team: DecryptoTeam | null;
}

/** The surface the stage renders under the task head; `waiting` is a pure waiting state. */
export type DecryptoTaskWork =
  | { readonly kind: 'clues'; readonly team: DecryptoTeam }
  | { readonly kind: 'decode'; readonly team: DecryptoTeam }
  | { readonly kind: 'intercept'; readonly team: DecryptoTeam }
  | { readonly kind: 'waiting' }
  | { readonly kind: 'reveal' }
  | { readonly kind: 'result'; readonly canContinue: true }
  | { readonly kind: 'result'; readonly canContinue: false; readonly waitingLine: string }
  | { readonly kind: 'tiebreakSubmit'; readonly team: DecryptoTeam }
  | { readonly kind: 'tiebreakJudge'; readonly team: DecryptoTeam }
  /** `team`: the team whose guesses the host is judging now. */
  | { readonly kind: 'tiebreakPublic'; readonly team: DecryptoTeam }
  | { readonly kind: 'ended'; readonly winner: DecryptoTeam | null; readonly facts: ReadingFacts };

export interface DecryptoTask {
  /** Null where the screen has no steps (tiebreak submission, the end). */
  readonly steps: readonly DecryptoTaskStep[] | null;
  readonly role: DecryptoTaskRole | null;
  /** The one bold sentence: what this viewer does now, or whom they wait for. */
  readonly sentence: string;
  /** The secondary line under the sentence; null when nothing helps. */
  readonly sub: string | null;
  /** The rules aside opened from the head's 「?」; null hides the 「?」. */
  readonly help: readonly string[] | null;
  /** Whom the room waits for, named by seat or team; null when this viewer is the one to act. */
  readonly waitingFor: string | null;
  readonly work: DecryptoTaskWork;
}

export interface DecryptoTaskInput {
  readonly game: DecryptoGame;
  readonly submissions: DecryptoSubmissions;
  /** The game's encryptors, present in every playing and ended view (`requireDecryptoPlayingView`). */
  readonly encryptors: DecryptoEncryptors;
  readonly isEnded: boolean;
  readonly myTeam: DecryptoTeam | null;
  /** The seat this client acts for (its own, or the bot it controls). */
  readonly seat: number | null;
  /** Whether the viewer is the room host, whichever seat they are answering for. */
  readonly isHost: boolean;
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

export function getDecryptoRoundMarks(entry: DecryptoHistoryEntry): DecryptoRoundMarks {
  return {
    decodedRight: sameDecryptoCode(entry.decode, entry.code),
    intercepted: sameDecryptoCode(entry.intercept, entry.code),
  };
}

/** One sentence for what the current round scored, from the revealed history. */
function summarizeDecryptoRound(game: DecryptoGame): string {
  const parts: string[] = [];
  let misses = 0;
  for (const team of DECRYPTO_TEAMS) {
    const entry = latestDecryptoEntry(game, team);
    if (entry === null) continue;
    const marks = getDecryptoRoundMarks(entry);
    if (!marks.decodedRight) misses += 1;
    if (marks.intercepted) parts.push(`${DECRYPTO_TEAM_NAMES[otherTeam(team)]}拦截成功 +1`);
  }
  if (misses === 2) parts.unshift('两队都没解对，各记 1 次误解');
  else
    for (const team of DECRYPTO_TEAMS) {
      const entry = latestDecryptoEntry(game, team);
      if (entry !== null && !getDecryptoRoundMarks(entry).decodedRight)
        parts.unshift(`${DECRYPTO_TEAM_NAMES[team]}没解对，记 1 次误解`);
    }
  if (parts.length > 0) return parts.join('，');
  return game.round === 1 ? '两队都解对了，没有记分' : '两队都解对，也都没被拦截，没有记分';
}

/** Explain the engine's judgement without deciding the winner again. */
function describeDecryptoOutcome(game: DecryptoGame): {
  readonly headline: string;
  readonly facts: ReadingFacts;
} {
  const outcome = game.outcome;
  // The engine ends a game only with an outcome (roundCommands: finished.outcome !== null).
  if (outcome === null)
    throw new Error(`[FAIL-FAST] Decrypto ended without an outcome (round ${game.round})`);
  const headline =
    outcome === 'shared' ? '平局：双方共同获胜' : `${DECRYPTO_TEAM_NAMES[outcome]}获胜`;
  const blueJudged = game.tiebreakJudgements.blue;
  const purpleJudged = game.tiebreakJudgements.purple;
  if (blueJudged !== null && purpleJudged !== null) {
    return {
      headline,
      facts: [
        ['判定', '比分持平，进入加赛'],
        ['蓝队', `猜对 ${blueJudged.filter(Boolean).length} 个`],
        ['紫队', `猜对 ${purpleJudged.filter(Boolean).length} 个`],
      ],
    };
  }
  const facts: [string, string][] = [];
  for (const team of DECRYPTO_TEAMS) {
    if (game.interceptions[team] >= DECRYPTO_MARK_LIMIT)
      facts.push([`${DECRYPTO_TEAM_NAMES[team]}拦截`, `满 ${DECRYPTO_MARK_LIMIT} 次`]);
    if (game.miscommunications[team] >= DECRYPTO_MARK_LIMIT)
      facts.push([`${DECRYPTO_TEAM_NAMES[team]}误解`, `满 ${DECRYPTO_MARK_LIMIT} 次`]);
  }
  if (facts.length === 0) facts.push(['轮次', `${DECRYPTO_MAX_ROUNDS} 轮打完`]);
  // A game ended outside the tiebreak has settled at least one round, so it has an ending.
  const ending = getDecryptoEnding(game);
  if (ending === null)
    throw new Error(`[FAIL-FAST] Decrypto ended with no settled round (round ${game.round})`);
  // Only a points decision explains itself with the margin; a direct win names its condition.
  if (ending.byPoints) {
    facts.push(['判定', '按拦截数减误解数']);
    for (const team of DECRYPTO_TEAMS) {
      facts.push([
        DECRYPTO_TEAM_NAMES[team],
        `${game.interceptions[team] - game.miscommunications[team]} 分`,
      ]);
    }
  }
  return { headline, facts };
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

function encryptorName(input: DecryptoTaskInput, team: DecryptoTeam): string {
  return `${DECRYPTO_TEAM_NAMES[team]}出题人 ${input.encryptors[team] + 1} 号`;
}

/** The capsule of a seated player outside the tiebreak: the encryptor, or the team itself. */
function seatedRole(isEncryptor: boolean, team: DecryptoTeam): DecryptoTaskRole {
  return { label: isEncryptor ? '出题人' : DECRYPTO_TEAM_NAMES[team], team };
}

const SPECTATOR_ROLE: DecryptoTaskRole = { label: '观战', team: null };

function deriveEncrypt(input: DecryptoTaskInput): DecryptoTask {
  const { game, myTeam, seat, submissions } = input;
  if (myTeam === null) {
    const pending = DECRYPTO_TEAMS.filter((team) => !submissions[team].clues);
    return {
      steps: roundSteps(game.round, () => false),
      role: SPECTATOR_ROLE,
      sentence: `等${pending.map((team) => encryptorName(input, team)).join('和')}写线索`,
      sub: null,
      help: null,
      waitingFor: pending.map((team) => encryptorName(input, team)).join('、'),
      work: { kind: 'waiting' },
    };
  }
  const opponent = otherTeam(myTeam);
  const isEncryptor = input.encryptors[myTeam] === seat;
  const steps = roundSteps(game.round, (key) => key === 'clues' && submissions[myTeam].clues);
  if (submissions[myTeam].clues) {
    return {
      steps,
      role: seatedRole(isEncryptor, myTeam),
      sentence: `本队线索已交，等${encryptorName(input, opponent)}写线索`,
      sub: null,
      help: null,
      waitingFor: encryptorName(input, opponent),
      work: { kind: 'waiting' },
    };
  }
  if (isEncryptor) {
    return {
      steps,
      role: seatedRole(true, myTeam),
      sentence: '按顺序给每个词写提示',
      sub: null,
      help: ['每条提示对应密码里一个号码的词。', '提示要让队友想到，又别让对方看出是哪个词。'],
      waitingFor: null,
      work: { kind: 'clues', team: myTeam },
    };
  }
  return {
    steps,
    role: seatedRole(false, myTeam),
    sentence: `等${encryptorName(input, myTeam)}写线索`,
    sub: null,
    help: [
      `出题人会按密码顺序给 ${DECRYPTO_CODE_LENGTH} 条提示。`,
      `你们再根据提示猜出 ${DECRYPTO_CODE_LENGTH} 个号码。`,
    ],
    waitingFor: encryptorName(input, myTeam),
    work: { kind: 'waiting' },
  };
}

function deriveGuess(input: DecryptoTaskInput): DecryptoTask {
  const { game, myTeam, seat, submissions } = input;
  const firstRound = game.round === 1;
  if (myTeam === null) {
    return {
      steps: roundSteps(game.round, (key) => key === 'clues'),
      role: SPECTATOR_ROLE,
      sentence: firstRound ? '两队正在解码' : '两队正在解码和拦截',
      sub: null,
      help: null,
      waitingFor: '蓝队和紫队',
      work: { kind: 'waiting' },
    };
  }
  const opponent = otherTeam(myTeam);
  const own = submissions[myTeam];
  const steps = roundSteps(
    game.round,
    (key) =>
      key === 'clues' || (key === 'decode' && own.decode) || (key === 'intercept' && own.intercept),
  );
  const isEncryptor = input.encryptors[myTeam] === seat;
  if (isDecryptoGuessDone(submissions, myTeam, game.round)) {
    return {
      steps,
      role: seatedRole(isEncryptor, myTeam),
      sentence: `本队已交齐，等${DECRYPTO_TEAM_NAMES[opponent]}`,
      sub: null,
      help: null,
      waitingFor: DECRYPTO_TEAM_NAMES[opponent],
      work: { kind: 'waiting' },
    };
  }
  if (isEncryptor) {
    return {
      steps,
      role: seatedRole(true, myTeam),
      sentence: '这轮别说话、别提示，等队友交答案',
      sub: null,
      help: null,
      waitingFor: `${DECRYPTO_TEAM_NAMES[myTeam]}队友`,
      work: { kind: 'waiting' },
    };
  }
  if (!own.decode) {
    return {
      steps,
      role: seatedRole(false, myTeam),
      sentence: '猜我方密码',
      sub: '点一格，再按号码',
      help: [
        '每条线索对应我方一个词。',
        `按顺序选出 ${DECRYPTO_CODE_LENGTH} 个号码。`,
        '全队商量好再交，只能交一次。',
      ],
      waitingFor: null,
      work: { kind: 'decode', team: myTeam },
    };
  }
  const opponentName = DECRYPTO_TEAM_NAMES[opponent];
  return {
    steps,
    role: { label: `拦截${opponentName}`, team: opponent },
    sentence: `猜${opponentName}的密码`,
    sub: `${opponentName}${isDecryptoGuessDone(submissions, opponent, game.round) ? '已交' : '还没交'}`,
    help: [
      `每一列是${opponentName}这个号码以前的线索。`,
      `${DECRYPTO_CODE_LENGTH} 个号码全猜中，我方记 1 次拦截。`,
    ],
    waitingFor: null,
    work: { kind: 'intercept', team: opponent },
  };
}

function deriveRevealOrResult(input: DecryptoTaskInput): DecryptoTask {
  const { game } = input;
  const steps = roundSteps(game.round, (key) => key !== 'reveal' || game.step === 'continue');
  if (game.step === 'reveal') {
    if (game.activeTeam === null)
      throw new Error(
        `[FAIL-FAST] Decrypto reveal without an active team (round ${game.round}, step ${game.step})`,
      );
    return {
      steps,
      role: null,
      sentence: `正在揭晓${DECRYPTO_TEAM_NAMES[game.activeTeam]}`,
      sub: null,
      help: null,
      waitingFor: null,
      work: { kind: 'reveal' },
    };
  }
  return {
    steps,
    role: null,
    sentence: summarizeDecryptoRound(game),
    sub: null,
    help: null,
    waitingFor: input.isHost ? null : '房主',
    // Continue only ever leads to round ≤ 8: the eighth round ends or goes to the tiebreak directly.
    work: input.isHost
      ? { kind: 'result', canContinue: true }
      : { kind: 'result', canContinue: false, waitingLine: `等房主进入第 ${game.round + 1} 轮` },
  };
}

function deriveTiebreakSubmit(input: DecryptoTaskInput): DecryptoTask {
  const { myTeam, submissions } = input;
  if (myTeam === null)
    return {
      steps: null,
      role: SPECTATOR_ROLE,
      sentence: '比分持平，两队正在写加赛答案',
      sub: null,
      help: null,
      waitingFor: DECRYPTO_TEAMS.filter((team) => !submissions[team].tiebreak)
        .map((team) => DECRYPTO_TEAM_NAMES[team])
        .join('和'),
      work: { kind: 'waiting' },
    };
  const opponent = otherTeam(myTeam);
  if (submissions[myTeam].tiebreak)
    return {
      steps: null,
      role: { label: '加赛', team: myTeam },
      sentence: `本队加赛答案已交，等${DECRYPTO_TEAM_NAMES[opponent]}`,
      sub: null,
      help: null,
      waitingFor: DECRYPTO_TEAM_NAMES[opponent],
      work: { kind: 'waiting' },
    };
  return {
    steps: null,
    role: { label: '加赛', team: opponent },
    sentence: `写出${DECRYPTO_TEAM_NAMES[opponent]}的 4 个词`,
    sub: `比分持平 · ${DECRYPTO_TEAM_NAMES[opponent]}${submissions[opponent].tiebreak ? '已交' : '还没交'}`,
    help: null,
    waitingFor: null,
    work: { kind: 'tiebreakSubmit', team: myTeam },
  };
}

function deriveTiebreakJudge(input: DecryptoTaskInput): DecryptoTask {
  const { game } = input;
  const pending = DECRYPTO_TEAMS.find((team) => game.tiebreakJudgements[team] === null);
  if (pending === undefined)
    throw new Error(
      `[FAIL-FAST] Decrypto tiebreak judging with both teams judged (round ${game.round}, step ${game.step})`,
    );
  const steps: DecryptoTaskStep[] = [
    ...DECRYPTO_TEAMS.map((team) => ({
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
  const target = otherTeam(pending);
  if (!input.isHost)
    return {
      steps,
      role: { label: '加赛', team: null },
      sentence: `房主正在判：${DECRYPTO_TEAM_NAMES[pending]}猜${DECRYPTO_TEAM_NAMES[target]}`,
      sub: null,
      help: null,
      waitingFor: '房主',
      work: { kind: 'tiebreakPublic', team: pending },
    };
  return {
    steps,
    role: { label: '加赛', team: pending },
    sentence: `点答对的词：${DECRYPTO_TEAM_NAMES[pending]}猜${DECRYPTO_TEAM_NAMES[target]}`,
    sub: null,
    help: null,
    waitingFor: null,
    work: { kind: 'tiebreakJudge', team: pending },
  };
}

/** Derives the one task of this viewer; every playing and ended cell yields exactly one sentence. */
export function deriveDecryptoTask(input: DecryptoTaskInput): DecryptoTask {
  const { game } = input;
  if (input.isEnded) {
    const { headline, facts } = describeDecryptoOutcome(game);
    return {
      steps: null,
      role: null,
      sentence: headline,
      sub: null,
      help: null,
      waitingFor: null,
      work: {
        kind: 'ended',
        facts,
        winner: game.outcome === 'blue' || game.outcome === 'purple' ? game.outcome : null,
      },
    };
  }
  switch (game.step) {
    case 'encrypt':
      return deriveEncrypt(input);
    case 'guess':
      return deriveGuess(input);
    case 'reveal':
    case 'continue':
      return deriveRevealOrResult(input);
    case 'tiebreakSubmit':
      return deriveTiebreakSubmit(input);
    case 'tiebreakJudge':
      return deriveTiebreakJudge(input);
  }
}
