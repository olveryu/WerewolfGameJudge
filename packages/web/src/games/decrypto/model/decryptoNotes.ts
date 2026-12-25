/**
 * The one derivation of a team's past clues, read by the stage's note board, the keyboard strip
 * and the 「两队每轮」 drawer. Input is one team's revealed history, which the engine appends round
 * by round and shows to every viewer; output is newest round first.
 */

import type { DecryptoHistoryEntry } from '@game-judge/game-engine/games/decrypto/public';

import type { JournalComparisonModel } from '@/features/room/components/JournalComparison';

import {
  DECRYPTO_DIGIT_INDEXES,
  DECRYPTO_TEAM_NAMES,
  DECRYPTO_TEAM_TONES,
  type DecryptoCodeNumber,
  getDecryptoRoundMarks,
  otherTeam,
  toCodeNumber,
} from './decryptoTask';

export interface DecryptoPastClue {
  readonly round: number;
  readonly clue: string;
}

export type DecryptoCluesByNumber = Readonly<
  Record<DecryptoCodeNumber, readonly DecryptoPastClue[]>
>;

/** One team's revealed clues per number, newest round first (the board's column order). */
export function decryptoCluesByNumber(
  entries: readonly DecryptoHistoryEntry[],
): DecryptoCluesByNumber {
  const byNumber: Record<DecryptoCodeNumber, DecryptoPastClue[]> = { 1: [], 2: [], 3: [], 4: [] };
  for (const entry of entries.toReversed())
    for (const index of DECRYPTO_DIGIT_INDEXES)
      byNumber[toCodeNumber(entry.code[index], entry.round)].push({
        round: entry.round,
        clue: entry.clues[index],
      });
  return byNumber;
}

/** The note board reads newest first; the final report keeps chronological order. */
export function decryptoRoundRows(entries: readonly DecryptoHistoryEntry[]) {
  return entries.toReversed().map((entry) => ({
    round: entry.round,
    comparison: roundComparison(entry, `第 ${entry.round} 轮`),
  }));
}

/** Only completed history can supply a comparison, never a live secret code. */
export function roundComparison(row: DecryptoHistoryEntry, title: string): JournalComparisonModel {
  const { team } = row;
  const { decode, intercept } = getDecryptoRoundMarks(row);
  const guesses = intercept === null ? [decode] : [decode, intercept];
  const verdict = decode.correct ? '解对' : '误解 +1';
  return {
    title,
    tone: DECRYPTO_TEAM_TONES[team],
    verdict: intercept?.correct ? `${verdict} · 被拦截` : verdict,
    passed: decode.correct && !intercept?.correct,
    subject: '线索',
    reference: '正确密码',
    answers: [
      `${DECRYPTO_TEAM_NAMES[team]}解码`,
      ...(intercept === null ? [] : [`${DECRYPTO_TEAM_NAMES[otherTeam(team)]}拦截`]),
    ],
    columns: DECRYPTO_DIGIT_INDEXES.map((index) => ({
      subject: row.clues[index],
      reference: String(toCodeNumber(row.code[index], row.round)),
      answers: guesses.map(({ guess, wrong }) => ({
        value: String(guess[index]),
        correct: !wrong[index],
      })),
    })),
  };
}

/** The number of revealed clues of one team: three per played round. */
export function countDecryptoPastClues(clues: DecryptoCluesByNumber): number {
  return clues[1].length + clues[2].length + clues[3].length + clues[4].length;
}
