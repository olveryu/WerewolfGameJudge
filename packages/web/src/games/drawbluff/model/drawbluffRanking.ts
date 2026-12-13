/** Drawbluff ranking rows for the shared `RoomRanking`: this picture's board and the final. */

import type {
  DrawbluffMatchView,
  DrawbluffViewModel,
} from '@game-judge/game-engine/games/drawbluff/public';

import type { RoomRankingRoundRow, RoomRankingRow } from '@/features/room/components/RoomRanking';
import { rankByScore } from '@/features/room/model/rankByScore';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import { toRankingScoreBar } from '@/features/room/model/rankingBar';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';

type RankingModule = 'drawbluff:round' | 'drawbluff:final';

interface DrawbluffRankingInput {
  readonly match: DrawbluffMatchView;
  readonly viewModel: DrawbluffViewModel;
  readonly effectiveSeat: number | null;
  readonly seats: RoomSeatDataSource;
}

function fail(module: RankingModule, problem: string): never {
  throw new Error(`[FAIL-FAST] ranking(${module}): ${problem}`);
}

function nameOf(module: RankingModule, viewModel: DrawbluffViewModel, seat: number): string {
  const view = viewModel.seats.find((item) => item.seat === seat);
  if (view === undefined) fail(module, `seat ${seat} has no name`);
  return view.displayName;
}

/** Every match seat with its total, ranked; the match keeps a score for every seat from the start. */
function rankTotals(module: RankingModule, match: DrawbluffMatchView) {
  const ranked = rankByScore(
    match.seats.map((seat) => {
      const total = match.scores[seat];
      if (total === undefined) fail(module, `seat ${seat} has no score`);
      return { seat, total };
    }),
    (entry) => entry.total,
  );
  return { ranked, leader: Math.max(0, ...ranked.map((entry) => entry.total)) };
}

/** This picture's board under the fake answers: its points on the running total (already added). */
export function buildDrawbluffRoundRanking({
  match,
  viewModel,
  effectiveSeat,
  seats,
}: DrawbluffRankingInput): readonly RoomRankingRoundRow[] {
  const { ranked, leader } = rankTotals('drawbluff:round', match);
  return ranked.map(({ seat, total, rank }) => {
    // The reveal projection carries every seat's gain; a missing one is a projection bug.
    const delta = match.gains[seat];
    if (delta === undefined) fail('drawbluff:round', `seat ${seat} has no gain`);
    return {
      seat,
      rank,
      displayName: nameOf('drawbluff:round', viewModel, seat),
      isSelf: seat === effectiveSeat,
      avatar: toRankingAvatar(seats, seat, 'drawbluff'),
      delta,
      total,
      bar: toRankingScoreBar({ total, gain: delta, leader }),
    };
  });
}

/** The final ranking: totals as 「n 分」. */
export function buildDrawbluffFinalRanking({
  match,
  viewModel,
  effectiveSeat,
  seats,
}: DrawbluffRankingInput): readonly RoomRankingRow[] {
  const { ranked, leader } = rankTotals('drawbluff:final', match);
  return ranked.map(({ seat, total, rank }) => ({
    seat,
    rank,
    displayName: nameOf('drawbluff:final', viewModel, seat),
    isSelf: seat === effectiveSeat,
    avatar: toRankingAvatar(seats, seat, 'drawbluff'),
    value: `${total} 分`,
    bar: toRankingScoreBar({ total, gain: 0, leader }),
  }));
}
