/** The single Decrypto end-of-round judgement, shared by the engine and the ended-screen copy. */

import {
  DECRYPTO_MAX_ROUNDS,
  DECRYPTO_TEAMS,
  type DecryptoCode,
  type DecryptoGame,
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
export function isSameDecryptoCode(left: DecryptoCode, right: DecryptoCode): boolean {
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
    before.interceptions.blue < 2 && marks.interceptions.blue >= 2;
  const purpleReachedInterceptionLimit =
    before.interceptions.purple < 2 && marks.interceptions.purple >= 2;
  const blueReachedMiscommunicationLimit =
    before.miscommunications.blue < 2 && marks.miscommunications.blue >= 2;
  const purpleReachedMiscommunicationLimit =
    before.miscommunications.purple < 2 && marks.miscommunications.purple >= 2;
  const blueWinsDirectly = marks.interceptions.blue >= 2 || marks.miscommunications.purple >= 2;
  const purpleWinsDirectly = marks.interceptions.purple >= 2 || marks.miscommunications.blue >= 2;
  const resolveByPoints =
    (blueReachedInterceptionLimit && purpleReachedInterceptionLimit) ||
    (blueReachedMiscommunicationLimit && purpleReachedMiscommunicationLimit) ||
    (blueReachedInterceptionLimit && blueReachedMiscommunicationLimit) ||
    (purpleReachedInterceptionLimit && purpleReachedMiscommunicationLimit) ||
    (round === DECRYPTO_MAX_ROUNDS && !blueWinsDirectly && !purpleWinsDirectly);
  const reachedEnd =
    round === DECRYPTO_MAX_ROUNDS ||
    marks.interceptions.blue >= 2 ||
    marks.interceptions.purple >= 2 ||
    marks.miscommunications.blue >= 2 ||
    marks.miscommunications.purple >= 2;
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

/**
 * Re-judges the last settled round of a game from its public history, so ended copy can say
 * whether the result came from a direct win or from points. Returns null before any round is
 * settled.
 */
export function getDecryptoEnding(game: DecryptoGame): DecryptoEnding | null {
  const blue = game.history.blue.at(-1);
  const purple = game.history.purple.at(-1);
  if (blue === undefined || purple === undefined || blue.round !== purple.round) return null;
  const last: Readonly<Record<DecryptoTeam, DecryptoHistoryEntry>> = { blue, purple };
  const interceptions = { ...game.interceptions };
  const miscommunications = { ...game.miscommunications };
  for (const team of DECRYPTO_TEAMS) {
    const own = last[team];
    const opponent = last[team === 'blue' ? 'purple' : 'blue'];
    if (!isSameDecryptoCode(own.decode, own.code)) miscommunications[team] -= 1;
    if (opponent.intercept !== null && isSameDecryptoCode(opponent.intercept, opponent.code))
      interceptions[team] -= 1;
  }
  return resolveDecryptoEnding(
    blue.round,
    { interceptions, miscommunications },
    { interceptions: game.interceptions, miscommunications: game.miscommunications },
  );
}
