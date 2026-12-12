/**
 * The one derivation of a team's past clues, read by the stage's note board, the keyboard strip
 * and the 「两队每轮」 drawer. Input is one team's revealed history, which the engine appends round
 * by round and shows to every viewer; output is newest round first.
 */

import type {
  DecryptoCode,
  DecryptoHistoryEntry,
} from '@game-judge/game-engine/games/decrypto/public';

import {
  type DecryptoCodeNumber,
  type DecryptoRoundMarks,
  getDecryptoRoundMarks,
  toCodeNumber,
} from './decryptoTask';

export interface DecryptoPastClue {
  readonly round: number;
  readonly clue: string;
}

export type DecryptoCluesByNumber = Readonly<
  Record<DecryptoCodeNumber, readonly DecryptoPastClue[]>
>;

const CLUE_INDEXES = [0, 1, 2] as const;

/** One team's revealed clues per number, newest round first (the board's column order). */
export function decryptoCluesByNumber(
  entries: readonly DecryptoHistoryEntry[],
): DecryptoCluesByNumber {
  const byNumber: Record<DecryptoCodeNumber, DecryptoPastClue[]> = { 1: [], 2: [], 3: [], 4: [] };
  for (const entry of entries.toReversed())
    for (const index of CLUE_INDEXES)
      byNumber[toCodeNumber(entry.code[index], entry.round)].push({
        round: entry.round,
        clue: entry.clues[index],
      });
  return byNumber;
}

export interface DecryptoRoundRow {
  readonly round: number;
  /** The three clues in clue order, each with the number it really stood for. */
  readonly clues: readonly { readonly number: DecryptoCodeNumber; readonly clue: string }[];
  readonly decode: DecryptoCode;
  /** Null in round 1, which has no interception. */
  readonly intercept: DecryptoCode | null;
  readonly marks: DecryptoRoundMarks;
}

/** One team's rounds, newest first, for the drawer's 每轮 list. */
export function decryptoRoundRows(
  entries: readonly DecryptoHistoryEntry[],
): readonly DecryptoRoundRow[] {
  return entries.toReversed().map((entry) => ({
    round: entry.round,
    clues: CLUE_INDEXES.map((index) => ({
      number: toCodeNumber(entry.code[index], entry.round),
      clue: entry.clues[index],
    })),
    decode: entry.decode,
    intercept: entry.intercept,
    marks: getDecryptoRoundMarks(entry),
  }));
}

/** The number of revealed clues of one team: three per played round. */
export function countDecryptoPastClues(clues: DecryptoCluesByNumber): number {
  return clues[1].length + clues[2].length + clues[3].length + clues[4].length;
}
