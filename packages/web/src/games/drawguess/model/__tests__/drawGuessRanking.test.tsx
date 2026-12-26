import { getDrawGuessViewModel } from '@game-judge/game-engine/games/drawguess/public';
import { render, screen } from '@testing-library/react';

import { DrawingReactionSummary } from '@/features/drawing/components/DrawingReactionCountList';
import { playDrawGuessTestGame, playDrawGuessTestRoundEnd } from '@/test-utils/drawguessState';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import {
  buildDrawGuessFinalRanking,
  buildDrawGuessRoundRanking,
  rankDrawGuessTotals,
  toDrawGuessStandingsRows,
} from '../drawGuessRanking';

const seats = seatSource([0, 1, 2, 3].map((seat) => seatViewModel(seat)));

describe('drawguess ranking', () => {
  it('ranks the final totals with ties and shows each drawer’s reactions, zeros included', () => {
    const ended = playDrawGuessTestGame([
      { guessers: [1, 2], filesDrawing: false },
      { guessers: [0, 3], filesDrawing: false },
    ]);
    const viewModel = getDrawGuessViewModel(ended, 0);
    const rows = buildDrawGuessFinalRanking({
      viewModel,
      seats: seatSource(
        [0, 1, 2, 3].map((seat) => seatViewModel(seat, { isSelf: seat === 2, isBot: seat === 0 })),
      ),
    });
    expect(rows.filter((row) => row.isSelf).map((row) => row.seat)).toEqual([2]);
    expect(rows).toHaveLength(4);
    expect(rows[0]!.rank).toBe(1);
    for (const row of rows) expect(row.value).toMatch(/^\d+ 分$/);
    render(<DrawingReactionSummary kind="drawers" rows={rows} />);
    expect(screen.getAllByRole('term')).toHaveLength(4);
    expect(screen.getAllByRole('img', { name: '鲜花 0' })).toHaveLength(4);
  });

  it('marks guessers who missed this round, not the drawer or the guessers who got it', () => {
    const roundEnd = playDrawGuessTestRoundEnd([{ guessers: [1, 2], filesDrawing: false }]);
    const { phase } = roundEnd;
    if (phase.kind !== 'roundEnd') throw new Error('expected roundEnd');
    const viewModel = getDrawGuessViewModel(roundEnd, 0);
    const rows = buildDrawGuessRoundRanking({ viewModel, phase, seats });
    const detailOf = (seat: number) => rows.find((row) => row.seat === seat)?.detail;
    const missed = [0, 1, 2, 3].filter(
      (seat) => seat !== phase.drawerSeat && !phase.guessedSeats.includes(seat),
    );
    expect(missed).toHaveLength(1);
    for (const seat of missed) expect(detailOf(seat)).toBe('没猜中');
    for (const seat of phase.guessedSeats) expect(detailOf(seat)).toBeUndefined();
    expect(rows.find((row) => row.seat === phase.drawerSeat)?.tag).toBe('画手');
  });

  it('ties an all-zero table at first place, every value 0 分', () => {
    const ended = playDrawGuessTestGame([]);
    const viewModel = getDrawGuessViewModel(ended, 0);
    const ranked = rankDrawGuessTotals(viewModel, () => 0);
    expect(ranked.every((entry) => entry.rank === 1)).toBe(true);
    const rows = toDrawGuessStandingsRows({ ranked, viewModel, seats });
    expect(rows.every((row) => row.value === '0 分')).toBe(true);
    expect(rows.some((row) => row.isSelf)).toBe(false);
    expect(rows.some((row) => row.tag !== undefined)).toBe(false);
  });
});
