/** Drawbluff ranking rows for the shared `RoomRanking`: this picture's board and the final. */

import type {
  DrawbluffMatchView,
  DrawbluffViewModel,
} from '@game-judge/game-engine/games/drawbluff/public';

import { DrawingReactionCountList } from '@/features/drawing/components/DrawingReactionCountList';
import {
  countDrawingReactions,
  type DrawingReaction,
} from '@/features/drawing/model/drawingReactions';
import type { RoomRankingRoundRow, RoomRankingRow } from '@/features/room/components/RoomRanking';
import { rankByScore } from '@/features/room/model/rankByScore';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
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
  return ranked;
}

const ARTIST_TAG = '画手';
const GUESSED_DETAIL = '猜中';

interface RevealSeat {
  readonly seat: number;
  readonly displayName: string;
}

/** What the reveal already resolved for this picture; the board only reads it, never re-derives it. */
export interface DrawbluffRoundReveal {
  readonly truth: { readonly artist: RevealSeat; readonly guessers: readonly RevealSeat[] };
  readonly picked: readonly {
    readonly text: string;
    readonly author: RevealSeat;
    readonly fooled: readonly RevealSeat[];
  }[];
}

/**
 * A guesser's line on the board: what they picked (猜中, or 选了 the fake), then whom their own
 * fake fooled. A guesser who neither picked nor fooled anyone gets no line.
 */
function guesserDetail(reveal: DrawbluffRoundReveal, seat: number): string | undefined {
  const isSeat = (person: RevealSeat) => person.seat === seat;
  const fakePicked = reveal.picked.find((fake) => fake.fooled.some(isSeat));
  const choice = reveal.truth.guessers.some(isSeat)
    ? GUESSED_DETAIL
    : fakePicked === undefined
      ? null
      : `选了 ${fakePicked.text}`;
  const fooled = reveal.picked
    .filter((fake) => isSeat(fake.author))
    .flatMap((fake) => fake.fooled.map((person) => person.displayName));
  const parts = [choice, fooled.length > 0 ? `骗到 ${fooled.join('、')}` : null].filter(
    (part) => part !== null,
  );
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * This picture's board under the fake answers: its points on the running total (already added).
 * The artist is tagged with the reactions this picture drew; each guesser's line says what they
 * picked and whom they fooled.
 */
export function buildDrawbluffRoundRanking({
  match,
  viewModel,
  effectiveSeat,
  seats,
  reveal,
  pictureReactions,
}: DrawbluffRankingInput & {
  readonly reveal: DrawbluffRoundReveal;
  readonly pictureReactions: Readonly<Record<number, DrawingReaction>>;
}): readonly RoomRankingRoundRow[] {
  const ranked = rankTotals('drawbluff:round', match);
  const artistSeat = reveal.truth.artist.seat;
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
export function buildDrawbluffFinalRanking({
  match,
  viewModel,
  effectiveSeat,
  seats,
}: DrawbluffRankingInput): readonly RoomRankingRow[] {
  const ranked = rankTotals('drawbluff:final', match);
  return ranked.map(({ seat, total, rank }) => ({
    seat,
    rank,
    displayName: nameOf('drawbluff:final', viewModel, seat),
    isSelf: seat === effectiveSeat,
    avatar: toRankingAvatar(seats, seat, 'drawbluff'),
    value: `${total} 分`,
  }));
}
