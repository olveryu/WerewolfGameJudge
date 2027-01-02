/** Drawbluff ranking rows for the shared `RoomRanking`: this picture's board and the final. */
import type {
  DrawbluffMatchView,
  DrawbluffViewModel,
} from '@game-judge/game-engine/games/drawbluff/public';

import { DrawingReactionCountList } from '@/features/drawing/components/DrawingReactionCountList';
import { drawingRow } from '@/features/drawing/components/DrawingStandings';
import {
  countDrawingReactions,
  type DrawingReaction,
  drawingReceipts,
  EMPTY_DRAWING_REACTION_COUNTS,
} from '@/features/drawing/model/drawingReactions';
import type { RoomRankingRoundRow } from '@/features/room/components/RoomRanking';
import { rankByScore } from '@/features/room/model/rankByScore';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';

type RankingModule = 'drawbluff:round' | 'drawbluff:final';

interface DrawbluffRankingInput {
  readonly match: DrawbluffMatchView;
  readonly viewModel: DrawbluffViewModel;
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
export function rankDrawbluffTotals(module: RankingModule, match: DrawbluffMatchView) {
  const ranked = rankByScore(
    match.seats.map((seat) => {
      const total = match.scores[seat];
      if (total === undefined) fail(module, `seat ${seat} has no score`);
      return { seat, total };
    }),
    (entry) => entry.total,
  );
  return ranked;
}

const ARTIST_TAG = '画手';
const GUESSED_DETAIL = '猜中';
const FOOLED_DETAIL = '被骗';

interface RevealSeat {
  readonly seat: number;
}

/** What the reveal already resolved for this picture; the board only reads it, never re-derives it. */
export interface DrawbluffRoundReveal {
  readonly truth: {
    readonly artist: RevealSeat;
    readonly guessers: readonly RevealSeat[];
    readonly directSeats: readonly number[];
  };
  readonly picked: readonly {
    readonly authors: readonly RevealSeat[];
    readonly fooled: readonly RevealSeat[];
  }[];
}

/**
 * A guesser's line on the board: why they scored, not what was written: 猜中 or 被骗 (picked a
 * fake), then how many their own fake fooled (骗到 n 人); the fakes card says who fooled whom. A
 * guesser who neither picked nor fooled anyone gets no line.
 */
function guesserDetail(reveal: DrawbluffRoundReveal, seat: number): string | undefined {
  const isSeat = (person: RevealSeat) => person.seat === seat;
  const choice = reveal.truth.directSeats.includes(seat)
    ? '神猜'
    : reveal.truth.guessers.some(isSeat)
      ? GUESSED_DETAIL
      : reveal.picked.some((fake) => fake.fooled.some(isSeat))
        ? FOOLED_DETAIL
        : null;
  const fooled = reveal.picked
    .filter((fake) => fake.authors.some(isSeat))
    .reduce((count, fake) => count + fake.fooled.length, 0);
  const parts = [choice, fooled > 0 ? `骗到 ${fooled} 人` : null].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * This picture's board under the fake answers: its points on the running total (already added).
 * The artist is tagged with the reactions this picture drew; each guesser's line says why they
 * scored.
 */
export function buildDrawbluffRoundRanking({
  match,
  viewModel,
  seats,
  reveal,
  pictureReactions,
}: DrawbluffRankingInput & {
  readonly reveal: DrawbluffRoundReveal;
  readonly pictureReactions: Readonly<Record<number, DrawingReaction>>;
}): readonly RoomRankingRoundRow[] {
  const ranked = rankDrawbluffTotals('drawbluff:round', match);
  const artistSeat = reveal.truth.artist.seat;
  return ranked.map(({ seat, total, rank }) => {
    // The reveal projection carries every seat's gain; a missing one is a projection bug.
    const delta = match.gains[seat];
    if (delta === undefined) fail('drawbluff:round', `seat ${seat} has no gain`);
    return {
      seat,
      rank,
      displayName: nameOf('drawbluff:round', viewModel, seat),
      isSelf: seats.getSeat(seat).isSelf,
      avatar: toRankingAvatar(seats, seat, 'drawbluff'),
      ...(seat === artistSeat
        ? {
            tag: ARTIST_TAG,
            detail: (
              <DrawingReactionCountList
                counts={countDrawingReactions(Object.values(pictureReactions))}
                look="icon"
              />
            ),
          }
        : withDetail(guesserDetail(reveal, seat))),
      delta,
      total,
    };
  });
}

function withDetail(detail: string | undefined): { readonly detail?: string } {
  return detail === undefined ? {} : { detail };
}

/** The final ranking: totals as 「n 分」. */
export function buildDrawbluffFinalRanking({ match, viewModel, seats }: DrawbluffRankingInput) {
  const ranked = rankDrawbluffTotals('drawbluff:final', match);
  const { total: reactionCounts, byArtist } = drawingReceipts(match.history);
  const ranking = ranked.map(({ seat, total, rank }) =>
    drawingRow(
      {
        seat,
        rank,
        displayName: nameOf('drawbluff:final', viewModel, seat),
        avatar: toRankingAvatar(seats, seat, 'drawbluff'),
        received: byArtist.get(seat) ?? EMPTY_DRAWING_REACTION_COUNTS,
        total,
      },
      seats.getSeat(seat).isSelf,
    ),
  );
  return { ranking, reactionCounts };
}
