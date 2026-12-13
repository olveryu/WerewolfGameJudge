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

describe('drawbluff ranking', () => {
  it('ranks this picture on the running total, every seat with its gain', () => {
    const round = input('reveal');
    const rows = buildDrawbluffRoundRanking(round);
    expect(rows.map((row) => row.seat).sort()).toEqual([...round.match.seats].sort());
    for (const row of rows) {
      expect(row.delta).toBe(round.match.gains[row.seat]);
      expect(row.total).toBe(round.match.scores[row.seat]);
      expect(row.bar.base + row.bar.gain).toBeLessThanOrEqual(1);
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

  it('fails fast when the projection lacks a seat gain', () => {
    const round = input('reveal');
    const [first] = round.match.seats;
    const gains = { ...round.match.gains };
    delete gains[first!];
    expect(() =>
      buildDrawbluffRoundRanking({ ...round, match: { ...round.match, gains } }),
    ).toThrow(`[FAIL-FAST] ranking(drawbluff:round): seat ${first} has no gain`);
  });
});
