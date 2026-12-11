import { describe, expect, it } from 'vitest';

import { drawbluffCompletionPayloadSchema, parseDrawbluffPublicStats } from '../publicStats';

const counts = {
  gamesPlayed: 0,
  correctGuesses: 0,
  votesCast: 0,
  fooledPlayers: 0,
  drawingGuesses: 0,
  flowersReceived: 0,
  eggsReceived: 0,
  tomatoesReceived: 0,
};

describe('Drawbluff statistics contracts', () => {
  it('rejects missing, invalid and unknown public counts instead of defaulting them', () => {
    expect(parseDrawbluffPublicStats({ gameType: 'drawbluff', ...counts })).toEqual({
      gameType: 'drawbluff',
      ...counts,
    });
    for (const gamesPlayed of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, undefined]) {
      expect(() =>
        parseDrawbluffPublicStats({ gameType: 'drawbluff', ...counts, gamesPlayed }),
      ).toThrow();
    }
    expect(() =>
      parseDrawbluffPublicStats({
        gameType: 'drawbluff',
        ...counts,
        gamesPlayed: 1,
        wins: 1,
      }),
    ).toThrow();
  });

  it('requires exact v2 facts matching the completion roster in seat order', () => {
    const payload = {
      roundId: 'round',
      completedAt: 1,
      participantUserIds: ['u1', 'u2'],
      completionVersion: 2,
      stats: [
        { userId: 'u1', ...counts, gamesPlayed: 1 },
        { userId: 'u2', ...counts, gamesPlayed: 1 },
      ],
    };
    expect(drawbluffCompletionPayloadSchema.parse(payload)).toEqual(payload);
    for (const stats of [
      [payload.stats[0]],
      [payload.stats[1], payload.stats[0]],
      [payload.stats[0], payload.stats[0]],
      [{ ...payload.stats[0], wins: 1 }, payload.stats[1]],
      [{ userId: 'u1', gamesPlayed: 2 }, payload.stats[1]],
    ]) {
      expect(drawbluffCompletionPayloadSchema.safeParse({ ...payload, stats }).success).toBe(false);
    }
    expect(() =>
      parseDrawbluffPublicStats({
        gameType: 'drawbluff',
        ...counts,
        correctGuesses: 1,
        votesCast: 0,
      }),
    ).toThrow();
  });
});
