import {
  getDrawbluffViewModel,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';

import {
  buildDrawbluffTestLobby,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import { buildDrawbluffRevealModel } from '../../room/stage/drawbluffRevealModel';
import { buildDrawbluffFinalRanking, buildDrawbluffRoundRanking } from '../drawbluffRanking';

const seats = seatSource(
  [0, 1, 2, 3].map((seat) => seatViewModel(seat, { isSelf: seat === 1, isBot: seat === 0 })),
);

function input(target: 'reveal' | 'ended') {
  const state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    target,
  );
  const projected = projectDrawbluffStateForUser(state, 'host');
  const { match } = projected;
  if (match === null) throw new Error('fixture has no match');
  return { match, viewModel: getDrawbluffViewModel(state, 0), seats };
}

function roundInput() {
  const round = input('reveal');
  const reveal = buildDrawbluffRevealModel(round.match, (seat) => ({
    seat,
    displayName: `座${seat}`,
    avatar: { seed: `seed-${seat}`, url: null },
  }));
  return { ...round, reveal, pictureReactions: round.match.reactions };
}

describe('drawbluff ranking', () => {
  it('ranks this picture on the running total, every seat with its gain', () => {
    const round = roundInput();
    const rows = buildDrawbluffRoundRanking(round);
    expect(rows.map((row) => row.seat).sort()).toEqual([...round.match.seats].sort());
    for (const row of rows) {
      expect(row.delta).toBe(round.match.gains[row.seat]);
      expect(row.total).toBe(round.match.scores[row.seat]);
    }
    expect(rows.filter((row) => row.isSelf).map((row) => row.seat)).toEqual([1]);
    rows
      .slice(1)
      .forEach((row, index) => expect(row.rank).toBeGreaterThanOrEqual(rows[index]!.rank));
  });

  it('formats final totals as points', () => {
    const final = input('ended');
    const { ranking: rows } = buildDrawbluffFinalRanking(final);
    expect(rows[0]!.rank).toBe(1);
    expect(rows.filter((row) => row.isSelf).map((row) => row.seat)).toEqual([1]);
    for (const row of rows) {
      const score = final.match.scores[row.seat];
      if (score === undefined) throw new Error('Missing final score');
      expect(row.value).toBe(`${score.toLocaleString('zh-CN')} 分`);
    }
  });

  it('tags the artist with this picture’s reactions and no guesser', () => {
    const round = roundInput();
    const rows = buildDrawbluffRoundRanking(round);
    const artistSeat = round.reveal.truth.artist.seat;
    const artist = rows.find((row) => row.seat === artistSeat);
    expect(artist?.tag).toBe('画手');
    expect(artist?.detail).toBeDefined();
    for (const row of rows.filter((item) => item.seat !== artistSeat)) {
      expect(row.tag).toBeUndefined();
    }
  });

  it('says why each guesser scored: 猜中 or 被骗, then how many their fake fooled', () => {
    const round = roundInput();
    const [artistSeat, a, b, c] = [0, 1, 2, 3];
    const person = (seat: number) => ({ seat });
    const rows = buildDrawbluffRoundRanking({
      ...round,
      reveal: {
        truth: { artist: person(artistSeat), guessers: [person(a)], directSeats: [] },
        picked: [
          { authors: [person(a)], fooled: [person(b)] },
          { authors: [person(b)], fooled: [person(c)] },
        ],
      },
    });
    const detailOf = (seat: number) => rows.find((row) => row.seat === seat)?.detail;
    expect(detailOf(a)).toBe('猜中 · 骗到 1 人');
    expect(detailOf(b)).toBe('被骗 · 骗到 1 人');
    expect(detailOf(c)).toBe('被骗');
  });

  it('gives a guesser who only fooled others just 骗到, and one who did neither no line', () => {
    const round = roundInput();
    const [artistSeat, a, b, c] = [0, 1, 2, 3];
    const person = (seat: number) => ({ seat });
    const rows = buildDrawbluffRoundRanking({
      ...round,
      reveal: {
        truth: { artist: person(artistSeat), guessers: [], directSeats: [] },
        picked: [{ authors: [person(a)], fooled: [person(b)] }],
      },
    });
    const detailOf = (seat: number) => rows.find((row) => row.seat === seat)?.detail;
    expect(detailOf(a)).toBe('骗到 1 人');
    expect(detailOf(c)).toBeUndefined();
  });

  it('fails fast when the projection lacks a seat gain', () => {
    const round = roundInput();
    const [first] = round.match.seats;
    const gains = { ...round.match.gains };
    delete gains[first!];
    expect(() =>
      buildDrawbluffRoundRanking({ ...round, match: { ...round.match, gains } }),
    ).toThrow(`[FAIL-FAST] ranking(drawbluff:round): seat ${first} has no gain`);
  });
});
