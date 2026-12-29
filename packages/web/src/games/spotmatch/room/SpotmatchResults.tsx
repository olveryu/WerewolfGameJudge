import type {
  SpotmatchSeatView,
  SpotmatchState,
  SpotmatchViewModel,
} from '@game-judge/game-engine/games/spotmatch/public';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';

import { NestedHeadings } from '@/components/SectionHeading';
import { GAME_PACK_REWARD_TEXT } from '@/features/gacha/packRewardCopy';
import { RoomWorkspaceBanner } from '@/features/room/components/RoomBanner';
import { RoomRanking, type RoomRankingRow } from '@/features/room/components/RoomRanking';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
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
function assertWinnerRanksFirst(rows: readonly RoomRankingRow[], winnerSeat: number): void {
  const winner = rows.find((row) => row.seat === winnerSeat);
  if (winner?.rank !== 1) {
    throw new Error(
      `[FAIL-FAST] ranking(spotmatch): winner seat ${winnerSeat} ranked ${winner?.rank ?? 'nowhere'}`,
    );
  }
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
  const winnerSeat = state.round?.winnerSeat ?? null;
  if (winnerSeat === null) {
    throw new Error('[FAIL-FAST] ranking(spotmatch): ended without winner seat');
  }
  const rows = viewModel.seats
    .toSorted((a, b) => rankOf(a) - rankOf(b) || a.seat - b.seat)
    .map((seat): RoomRankingRow => ({
      seat: seat.seat,
      rank: rankOf(seat),
      displayName: seat.displayName,
      isSelf: seats.getSeat(seat.seat).isSelf,
      avatar: toRankingAvatar(seats, seat.seat, 'spotmatch'),
      // The winner's line leads with how the game ended.
      detail:
        seat.seat === winnerSeat
          ? `率先出完 · 出对 ${seat.correct} · 误点 ${seat.mistakes}`
          : `出对 ${seat.correct} · 误点 ${seat.mistakes}`,
      value: `剩余 ${remainingOf(seat)} 张`,
    }));
  assertWinnerRanksFirst(rows, winnerSeat);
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
