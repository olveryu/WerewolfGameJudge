import type {
  SpotmatchSeatView,
  SpotmatchState,
  SpotmatchViewModel,
} from '@game-judge/game-engine/games/spotmatch/public';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';

import { HeadingsUnderTitle } from '@/components/SectionHeading';
import { GAME_PACK_REWARD_TEXT } from '@/features/gacha/packRewardCopy';
import { RoomRanking, type RoomRankingRow } from '@/features/room/components/RoomRanking';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { toRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';
import IconTrophyOutline from '~icons/ion/trophy-outline';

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

/** Final facts use the engine's ranks; the winner is the ranking's spotlight card. */
export function SpotmatchResults({
  state,
  viewModel,
  effectiveSeat,
  seats,
}: {
  readonly state: SpotmatchState;
  readonly viewModel: SpotmatchViewModel;
  readonly effectiveSeat: number | null;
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
      isSelf: seat.seat === effectiveSeat,
      avatar: toRankingAvatar(seats, seat.seat, 'spotmatch'),
      // The winner's line leads with how the game ended, on a line of its own.
      detail:
        seat.seat === winnerSeat ? (
          <>
            率先出完
            <br />
            {`出对 ${seat.correct} · 误点 ${seat.mistakes}`}
          </>
        ) : (
          `出对 ${seat.correct} · 误点 ${seat.mistakes}`
        ),
      value: `剩余 ${remainingOf(seat)} 张`,
      // Progress toward finishing: the engine keeps remaining + correct === cardsPerPlayer.
      bar: { base: seat.correct / state.config.cardsPerPlayer, gain: 0 },
    }));
  assertWinnerRanksFirst(rows, winnerSeat);
  return (
    <section className="spotmatch-result" data-testid={TESTIDS.spotmatchResult}>
      <RoomTaskHeading icon={<IconTrophyOutline />} title="本局结束" />
      <HeadingsUnderTitle>
        <RoomRanking kind="final" title="最终排名" rows={rows} />
      </HeadingsUnderTitle>
      <p className="spotmatch-result-note">
        {state.round?.isTest
          ? '含机器人，不计战绩与奖励'
          : `符合条件的玩家获得 ${GAME_COMPLETION_REWARDS.spotmatch.xpEarned} XP 和 ${GAME_PACK_REWARD_TEXT}`}
      </p>
    </section>
  );
}
