/** The single Decrypto end-of-round judgement, shared by the engine and the ended-screen copy. */

import {
  DECRYPTO_MARK_LIMIT,
  DECRYPTO_MAX_ROUNDS,
  DECRYPTO_TEAMS,
  type DecryptoCode,
  type DecryptoGame,
  type DecryptoHistory,
  type DecryptoHistoryEntry,
  type DecryptoMarks,
  type DecryptoTeam,
} from '../state/types';

/** Interception and miscommunication marks of both teams at one moment. */
export interface DecryptoMarkTally {
  readonly interceptions: DecryptoMarks;
  readonly miscommunications: DecryptoMarks;
}

/** How a finished round settles the game. */
export interface DecryptoEnding {
  /** Whether the game ends after this round. */
  readonly reachedEnd: boolean;
  /** Whether the winner is decided by interceptions minus miscommunications. */
  readonly byPoints: boolean;
  /** The winner, or null when the game continues or the score is tied. */
  readonly outcome: DecryptoTeam | null;
}

/** Whether two codes have the same digits in the same order. */
function isSameDecryptoCode(left: DecryptoCode, right: DecryptoCode): boolean {
  return left.every((value, index) => value === right[index]);
}

/**
 * Judges a finished round from the marks before and after it. A team that alone reaches its
 * second interception or its opponent's second miscommunication wins directly; rulebook
 * simultaneous outcomes and an undecided eighth round go to points.
 */
export function resolveDecryptoEnding(
  round: number,
  before: DecryptoMarkTally,
  marks: DecryptoMarkTally,
): DecryptoEnding {
  const blueMargin = marks.interceptions.blue - marks.miscommunications.blue;
  const purpleMargin = marks.interceptions.purple - marks.miscommunications.purple;
  const blueReachedInterceptionLimit =
    before.interceptions.blue < DECRYPTO_MARK_LIMIT &&
    marks.interceptions.blue >= DECRYPTO_MARK_LIMIT;
  const purpleReachedInterceptionLimit =
    before.interceptions.purple < DECRYPTO_MARK_LIMIT &&
    marks.interceptions.purple >= DECRYPTO_MARK_LIMIT;
  const blueReachedMiscommunicationLimit =
    before.miscommunications.blue < DECRYPTO_MARK_LIMIT &&
    marks.miscommunications.blue >= DECRYPTO_MARK_LIMIT;
  const purpleReachedMiscommunicationLimit =
    before.miscommunications.purple < DECRYPTO_MARK_LIMIT &&
    marks.miscommunications.purple >= DECRYPTO_MARK_LIMIT;
  const blueWinsDirectly =
    marks.interceptions.blue >= DECRYPTO_MARK_LIMIT ||
    marks.miscommunications.purple >= DECRYPTO_MARK_LIMIT;
  const purpleWinsDirectly =
    marks.interceptions.purple >= DECRYPTO_MARK_LIMIT ||
    marks.miscommunications.blue >= DECRYPTO_MARK_LIMIT;
  const resolveByPoints =
    (blueReachedInterceptionLimit && purpleReachedInterceptionLimit) ||
    (blueReachedMiscommunicationLimit && purpleReachedMiscommunicationLimit) ||
    (blueReachedInterceptionLimit && blueReachedMiscommunicationLimit) ||
    (purpleReachedInterceptionLimit && purpleReachedMiscommunicationLimit) ||
    (round === DECRYPTO_MAX_ROUNDS && !blueWinsDirectly && !purpleWinsDirectly);
  const reachedEnd =
    round === DECRYPTO_MAX_ROUNDS ||
    marks.interceptions.blue >= DECRYPTO_MARK_LIMIT ||
    marks.interceptions.purple >= DECRYPTO_MARK_LIMIT ||
    marks.miscommunications.blue >= DECRYPTO_MARK_LIMIT ||
    marks.miscommunications.purple >= DECRYPTO_MARK_LIMIT;
  const outcome = !reachedEnd
    ? null
    : resolveByPoints
      ? blueMargin === purpleMargin
        ? null
        : blueMargin > purpleMargin
          ? 'blue'
          : 'purple'
      : blueWinsDirectly
        ? 'blue'
        : 'purple';
  return { reachedEnd, byPoints: reachedEnd && resolveByPoints, outcome };
}

/** One settled round: each team's history entry for it. */
export type DecryptoSettledRound = Readonly<Record<DecryptoTeam, DecryptoHistoryEntry>>;

/** The last settled round of a history, or null before both teams have one for the same round. */
export function getLastSettledDecryptoRound(history: DecryptoHistory): DecryptoSettledRound | null {
  const blue = history.blue.at(-1);
  const purple = history.purple.at(-1);
  if (blue === undefined || purple === undefined || blue.round !== purple.round) return null;
  return { blue, purple };
}

/**
 * The single marking rule: a team that misreads its own code earns a miscommunication, and a team
 * whose interception matches the opponent's code earns an interception (none in round 1, where the
 * entry has no interception).
 */
export function scoreDecryptoRound(round: DecryptoSettledRound): DecryptoMarkTally {
  const interceptions = { blue: 0, purple: 0 };
  const miscommunications = { blue: 0, purple: 0 };
  for (const team of DECRYPTO_TEAMS) {
    const own = round[team];
    const opponent = round[team === 'blue' ? 'purple' : 'blue'];
    if (!isSameDecryptoCode(own.decode, own.code)) miscommunications[team] = 1;
    if (opponent.intercept !== null && isSameDecryptoCode(opponent.intercept, opponent.code))
      interceptions[team] = 1;
  }
  return { interceptions, miscommunications };
}

/** Adds (or, with -1, removes) one round's marks. */
export function shiftDecryptoMarks(
  base: DecryptoMarkTally,
  round: DecryptoMarkTally,
  sign: 1 | -1,
): DecryptoMarkTally {
  const shift = (left: DecryptoMarks, right: DecryptoMarks): DecryptoMarks => ({
    blue: left.blue + sign * right.blue,
    purple: left.purple + sign * right.purple,
  });
  return {
    interceptions: shift(base.interceptions, round.interceptions),
    miscommunications: shift(base.miscommunications, round.miscommunications),
  };
}

/**
 * Re-judges the last settled round of a game from its public history, so ended copy can say
 * whether the result came from a direct win or from points. Returns null before any round is
 * settled.
 */
export function getDecryptoEnding(game: DecryptoGame): DecryptoEnding | null {
  const last = getLastSettledDecryptoRound(game.history);
  if (last === null) return null;
  const marks = { interceptions: game.interceptions, miscommunications: game.miscommunications };
  return resolveDecryptoEnding(
    last.blue.round,
    shiftDecryptoMarks(marks, scoreDecryptoRound(last), -1),
    marks,
  );
}
