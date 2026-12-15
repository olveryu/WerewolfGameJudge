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

const seats = seatSource([0, 1, 2, 3].map((seat) => seatViewModel(seat)));

function input(target: 'reveal' | 'ended') {
  const state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    target,
  );
  const projected = projectDrawbluffStateForUser(state, 'host');
  const { match } = projected;
  if (match === null) throw new Error('fixture has no match');
  return { match, viewModel: getDrawbluffViewModel(state, 0), effectiveSeat: 0, seats };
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
    expect(rows.filter((row) => row.isSelf).map((row) => row.seat)).toEqual([0]);
    rows
      .slice(1)
      .forEach((row, index) => expect(row.rank).toBeGreaterThanOrEqual(rows[index]!.rank));
  });

  it('formats final totals as points', () => {
    const final = input('ended');
    const rows = buildDrawbluffFinalRanking(final);
    expect(rows[0]!.rank).toBe(1);
    for (const row of rows) expect(row.value).toBe(`${final.match.scores[row.seat]} 分`);
  });

  it('tags the artist with this picture’s reactions and says what each guesser picked and fooled', () => {
    const round = roundInput();
    const rows = buildDrawbluffRoundRanking(round);
    const { reveal } = round;
    const artist = rows.find((row) => row.seat === reveal.truth.artist.seat);
    expect(artist?.tag).toBe('画手');
    expect(artist?.detail).toBeDefined();
    for (const row of rows) {
      if (row.seat === reveal.truth.artist.seat) continue;
      expect(row.tag).toBeUndefined();
      const guessed = reveal.truth.guessers.some((person) => person.seat === row.seat);
      const picked = reveal.picked.find((fake) => fake.fooled.some((p) => p.seat === row.seat));
      const fooled = reveal.picked
        .filter((fake) => fake.author.seat === row.seat)
        .flatMap((fake) => fake.fooled.map((p) => p.displayName));
      const expected = [
        guessed ? '猜中' : picked === undefined ? null : `选了 ${picked.text}`,
        fooled.length > 0 ? `骗到 ${fooled.join('、')}` : null,
      ].filter((part) => part !== null);
      expect(row.detail).toBe(expected.length > 0 ? expected.join(' · ') : undefined);
    }
  });

  it('writes 选了 for a fake pick and joins the people a fake fooled', () => {
    const round = roundInput();
    const [artistSeat, a, b, c] = [0, 1, 2, 3];
    const person = (seat: number) => ({ seat, displayName: `座${seat}` });
    const rows = buildDrawbluffRoundRanking({
      ...round,
      reveal: {
        truth: { artist: person(artistSeat), guessers: [person(a)] },
        picked: [{ text: '假答案3', author: person(a), fooled: [person(b), person(c)] }],
      },
    });
    const detailOf = (seat: number) => rows.find((row) => row.seat === seat)?.detail;
    expect(detailOf(a)).toBe('猜中 · 骗到 座2、座3');
    expect(detailOf(b)).toBe('选了 假答案3');
    expect(detailOf(c)).toBe('选了 假答案3');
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
