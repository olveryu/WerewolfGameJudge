import type {
  SpotmatchSeatView,
  SpotmatchState,
  SpotmatchViewModel,
} from '@game-judge/game-engine/games/spotmatch/public';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';

import cards from '@/assets/journal/setting-cards.webp';
import { NestedHeadings } from '@/components/SectionHeading';
import { GAME_PACK_REWARD_TEXT } from '@/features/gacha/packRewardCopy';
import { RoomWorkspaceBanner } from '@/features/room/components/RoomBanner';
import { RoomRanking } from '@/features/room/components/RoomRanking';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import type { PublicRankingRow } from '@/features/room/review/types';
import { TESTIDS } from '@/testids';

import { createSpotmatchRoomSummarySettings } from './spotmatchRoomAdapter';

function rankOf(seat: SpotmatchSeatView): number {
  if (seat.rank === null) {
    throw new Error(`[FAIL-FAST] ranking(spotmatch): seat ${seat.seat} has no final rank`);
  }
  return seat.rank;
}

function remainingOf(seat: SpotmatchSeatView): number {
  if (seat.remaining === null) {
    throw new Error(`[FAIL-FAST] ranking(spotmatch): seat ${seat.seat} has no remaining`);
  }
  return seat.remaining;
}

/** The engine names one winner; its seat must head the ranking the engine's ranks produce. */
function assertWinnerRanksFirst(rows: readonly PublicRankingRow[], winnerSeat: number): void {
  const winner = rows.find((row) => row.seat === winnerSeat);
  if (winner?.rank !== 1) {
    throw new Error(
      `[FAIL-FAST] ranking(spotmatch): winner seat ${winnerSeat} ranked ${winner?.rank ?? 'nowhere'}`,
    );
  }
}

/** Use actual final ranks for all readers; equal remaining counts retain ties. */
export function spotmatchRanking(
  state: SpotmatchState,
  viewModel: SpotmatchViewModel,
  avatarForSeat: (seat: number) => PublicRankingRow['avatar'],
) {
  const winnerSeat = state.round?.winnerSeat ?? null;
  if (winnerSeat === null) {
    throw new Error('[FAIL-FAST] ranking(spotmatch): ended without winner seat');
  }
  const rows = viewModel.seats
    .toSorted((a, b) => rankOf(a) - rankOf(b) || a.seat - b.seat)
    .map((seat): PublicRankingRow => ({
      seat: seat.seat,
      rank: rankOf(seat),
      displayName: seat.displayName,
      avatar: avatarForSeat(seat.seat),
      ...(remainingOf(seat) > 0 && { valueArt: cards }),
      // The winner's line leads with how the game ended.
      detail:
        seat.seat === winnerSeat
          ? `率先出完 · 出对 ${seat.correct} · 误点 ${seat.mistakes}`
          : `出对 ${seat.correct} · 误点 ${seat.mistakes}`,
      value: `剩余 ${remainingOf(seat)} 张`,
    }));
  assertWinnerRanksFirst(rows, winnerSeat);
  return rows;
}

/** Final facts use the engine's ranks; the winner is the ranking's champion banner. */
export function SpotmatchResults({
  state,
  viewModel,
  seats,
}: {
  readonly state: SpotmatchState;
  readonly viewModel: SpotmatchViewModel;
  readonly seats: RoomSeatDataSource;
}) {
  const rows = spotmatchRanking(state, viewModel, (seat) =>
    toRankingAvatar(seats, seat, 'spotmatch'),
  ).map((row) => ({ ...row, isSelf: seats.getSeat(row.seat).isSelf }));
  return (
    <section className="spotmatch-result" data-testid={TESTIDS.spotmatchResult}>
      <RoomWorkspaceBanner
        gameType="spotmatch"
        title="一眼成对"
        playerCount={state.config.numberOfPlayers}
        settings={createSpotmatchRoomSummarySettings(state.config)}
      />
      <NestedHeadings>
        <RoomRanking kind="final" title="最终排名" rows={rows} />
      </NestedHeadings>
      <p className="ink-aside">
        {state.round?.isTest
          ? '含机器人，不计战绩与奖励'
          : `符合条件的玩家获得 ${GAME_COMPLETION_REWARDS.spotmatch.xpEarned} XP 和 ${GAME_PACK_REWARD_TEXT}`}
      </p>
    </section>
  );
}
