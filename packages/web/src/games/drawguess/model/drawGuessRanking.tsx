/** DrawGuess ranking rows for the shared `RoomRanking`: this round, the standings and the final. */

import type {
  DrawGuessState,
  DrawGuessViewModel,
} from '@game-judge/game-engine/games/drawguess/public';

import { DrawingReactionCountList } from '@/features/drawing/components/DrawingReactionCountList';
import { EMPTY_DRAWING_REACTION_COUNTS } from '@/features/drawing/model/drawingReactions';
import type { RoomRankingRoundRow, RoomRankingRow } from '@/features/room/components/RoomRanking';
import { rankByScore } from '@/features/room/model/rankByScore';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';

import {
  countDrawGuessReactionReceiptsByDrawer,
  countDrawGuessRoundReactionReceipts,
} from './drawGuessReactionCounts';
import { formatDrawGuessScore } from './drawGuessResults';

type DrawGuessRoundEndPhase = Extract<DrawGuessState['phase'], { readonly kind: 'roundEnd' }>;

/** The drawer's label on the board (the current drawer during play, this round's at settlement). */
const DRAWER_TAG = '画手';
/** Detail on a guesser's row when they did not get the word this round. */
const MISSED_DETAIL = '没猜中';

/** One seat's total, ranked over the whole table; a caller may take the leaders before making rows. */
export interface RankedDrawGuessScore {
  readonly seat: number;
  readonly total: number;
  readonly rank: number;
}

/** Ranks every seated player by the total `read` gives. */
export function rankDrawGuessTotals(
  viewModel: DrawGuessViewModel,
  read: (seat: number) => number,
): readonly RankedDrawGuessScore[] {
  return rankByScore(
    viewModel.seats.map((seat) => ({ seat: seat.seat, total: read(seat.seat) })),
    (entry) => entry.total,
  );
}

/**
 * Every seated player ranked by the running score. The engine lists only seats that have scored;
 * a missing key is 0 points by the protocol, as the engine itself reads it.
 */
export function rankDrawGuessRunningTotals(
  viewModel: DrawGuessViewModel,
): readonly RankedDrawGuessScore[] {
  return rankDrawGuessTotals(viewModel, (seat) => viewModel.scores[seat] ?? 0);
}

function seatView(viewModel: DrawGuessViewModel, seat: number) {
  const view = viewModel.seats.find((item) => item.seat === seat);
  if (view === undefined)
    throw new Error(`[FAIL-FAST] ranking(drawguess): seat ${seat} has no view`);
  return view;
}

/** This round's board: everyone's round points on the running total, the drawer tagged with reactions, guessers who missed marked. */
export function buildDrawGuessRoundRanking({
  viewModel,
  phase,
  effectiveSeat,
  seats,
}: {
  readonly viewModel: DrawGuessViewModel;
  readonly phase: DrawGuessRoundEndPhase;
  readonly effectiveSeat: number | null;
  readonly seats: RoomSeatDataSource;
}): readonly RoomRankingRoundRow[] {
  // `roundScores` lists only seats that scored this round; a missing key is 0 points.
  const ranked = rankDrawGuessRunningTotals(viewModel);
  return ranked.map(({ seat, total, rank }) => {
    const view = seatView(viewModel, seat);
    const delta = phase.roundScores[seat] ?? 0;
    return {
      seat,
      rank,
      displayName: view.displayName,
      isSelf: seat === effectiveSeat,
      avatar: toRankingAvatar(seats, seat, 'drawguess'),
      ...(view.isDrawer
        ? {
            tag: DRAWER_TAG,
            detail: (
              <DrawingReactionCountList
                counts={countDrawGuessRoundReactionReceipts(phase.reactionsBySeat)}
                look="icon"
              />
            ),
          }
        : phase.guessedSeats.includes(seat)
          ? {}
          : { detail: MISSED_DETAIL }),
      delta,
      total,
    };
  });
}

/** Standings rows from already-ranked totals (the whole table, or the leaders taken from it). */
export function toDrawGuessStandingsRows({
  ranked,
  viewModel,
  effectiveSeat,
  seats,
}: {
  readonly ranked: readonly RankedDrawGuessScore[];
  readonly viewModel: DrawGuessViewModel;
  readonly effectiveSeat: number | null;
  readonly seats: RoomSeatDataSource;
}): readonly RoomRankingRow[] {
  return ranked.map(({ seat, total, rank }) => {
    const view = seatView(viewModel, seat);
    return {
      seat,
      rank,
      displayName: view.displayName,
      isSelf: seat === effectiveSeat,
      avatar: toRankingAvatar(seats, seat, 'drawguess'),
      value: formatDrawGuessScore(total),
      points: total,
    };
  });
}

/** The final ranking: totals, and every player's reactions received as a drawer (zeros included). */
export function buildDrawGuessFinalRanking({
  viewModel,
  effectiveSeat,
  seats,
}: {
  readonly viewModel: DrawGuessViewModel;
  readonly effectiveSeat: number | null;
  readonly seats: RoomSeatDataSource;
}): readonly RoomRankingRow[] {
  const ranked = rankDrawGuessTotals(viewModel, (seat) => viewModel.totalScores[seat] ?? 0);
  const receivedByDrawer = countDrawGuessReactionReceiptsByDrawer(viewModel.turnHistory);
  return ranked.map(({ seat, total, rank }) => ({
    seat,
    rank,
    displayName: seatView(viewModel, seat).displayName,
    isSelf: seat === effectiveSeat,
    avatar: toRankingAvatar(seats, seat, 'drawguess'),
    // A player who never drew received nothing: zero is the count, not missing data.
    detail: (
      <DrawingReactionCountList
        counts={receivedByDrawer[seat] ?? EMPTY_DRAWING_REACTION_COUNTS}
        look="icon"
      />
    ),
    value: formatDrawGuessScore(total),
    points: total,
  }));
}
