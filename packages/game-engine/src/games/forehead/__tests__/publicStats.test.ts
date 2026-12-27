import { describe, expect, it } from 'vitest';

import { foreheadCompletionPayloadSchema, parseForeheadPublicStats } from '../publicStats';

const stats = {
  gameType: 'forehead',
  gamesPlayed: 5,
  solved: 3,
  wins: 2,
  asks: 9,
  mistakes: 4,
};

describe('Forehead statistics contracts', () => {
  it('rejects missing, invalid, unknown and contradictory public counts', () => {
    expect(parseForeheadPublicStats(stats)).toEqual(stats);
    for (const patch of [
      { gamesPlayed: -1 },
      { asks: 0.5 },
      { mistakes: Number.MAX_SAFE_INTEGER + 1 },
      { solved: undefined },
      { wins: 4 },
      { solved: 6 },
      { losses: 1 },
    ]) {
      expect(() => parseForeheadPublicStats({ ...stats, ...patch })).toThrow();
    }
  });

  it('requires exact v2 facts matching the completion roster in seat order', () => {
    const fact = { userId: 'u1', gamesPlayed: 1, solved: 1, wins: 1, asks: 2, mistakes: 0 };
    const other = { userId: 'u2', gamesPlayed: 1, solved: 0, wins: 0, asks: 0, mistakes: 1 };
    const payload = {
      roundId: 'round',
      completedAt: 1,
      participantUserIds: ['u1', 'u2'],
      completionVersion: 2,
      stats: [fact, other],
    };
    expect(foreheadCompletionPayloadSchema.parse(payload)).toEqual(payload);
    // The cheapest win the rules allow: solved without a question or a wrong guess.
    const freeWin = { ...payload, stats: [{ ...fact, asks: 0 }, other] };
    expect(foreheadCompletionPayloadSchema.parse(freeWin)).toEqual(freeWin);
    for (const facts of [
      [fact],
      [other, fact],
      [fact, fact],
      [{ ...fact, gamesPlayed: 2 }, other],
      [{ ...fact, solved: 0 }, other],
      [{ ...fact, asks: -1 }, other],
      [{ ...fact, score: 1 }, other],
      // Asked in three turns but never guessed: not eligible.
      [fact, { ...other, asks: 3, mistakes: 0 }],
    ]) {
      expect(foreheadCompletionPayloadSchema.safeParse({ ...payload, stats: facts }).success).toBe(
        false,
      );
    }
  });
});
