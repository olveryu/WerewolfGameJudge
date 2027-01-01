import './ForeheadResults.css';

import type { ForeheadConfig, ForeheadResult } from '@game-judge/game-engine/games/forehead/public';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';

import { PlacedHeading } from '@/components/SectionHeading';
import { GAME_PACK_REWARD_TEXT } from '@/features/gacha/packRewardCopy';
import { RoomWorkspaceBanner } from '@/features/room/components/RoomBanner';
import { RoomRanking } from '@/features/room/components/RoomRanking';
import { foreheadRanking, toForeheadResultModel } from '@/games/forehead/model/foreheadResult';
import { TESTIDS } from '@/testids';

import { createForeheadSummarySettings } from './foreheadRoomAdapter';

/** The settled identity cards and penalties, including players who left. */
export function ForeheadResults({
  config,
  userId,
  result,
}: {
  readonly userId: string;
  readonly result: ForeheadResult;
  readonly config: ForeheadConfig;
}) {
  const model = toForeheadResultModel(result);
  return (
    <section className="forehead-result" data-testid={TESTIDS.foreheadResult}>
      <RoomWorkspaceBanner
        gameType="forehead"
        title="猜猜我是谁"
        playerCount={config.numberOfPlayers}
        settings={createForeheadSummarySettings(config)}
      >
        <div className="room-banner-copy">
          <span>猜猜我是谁 · 本局结束</span>
          <PlacedHeading>最终排名</PlacedHeading>
        </div>
      </RoomWorkspaceBanner>
      <RoomRanking
        kind="cards"
        rows={foreheadRanking(model)}
        selfSeat={result.rows.find((row) => row.userId === userId)?.seat}
      />
      <p className="ink-aside">
        {model.isTest
          ? '测试局，不计战绩和奖励'
          : `在本局猜过牌的注册玩家获得 ${GAME_COMPLETION_REWARDS.forehead.xpEarned} XP 和 ${GAME_PACK_REWARD_TEXT}`}
      </p>
    </section>
  );
}
