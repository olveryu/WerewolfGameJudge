import {
  GameStatsBar,
  GameStatsGroup,
  GameStatsNote,
  GameStatsPanel,
  GameStatsReactionTotals,
  GameStatsRow,
} from '@/components/GameStatsPanel';
import type { GameStatsProps } from '@/games/model/GameStatsProps';

import { useDrawGuessPublicStats } from '../hooks/useDrawGuessPublicStats';

export const drawGuessMatchResult = { showScore: true, metrics: { rank: '第 {} 名' } } as const;

export function DrawGuessStatsPanel({ userId, onGamesPlayedChange }: GameStatsProps) {
  const { data, isPending, isError } = useDrawGuessPublicStats(userId);
  const averageGuessTime =
    data !== undefined && data.guessTimedRounds > 0
      ? `${(data.guessTimeMs / data.guessTimedRounds / 1000).toFixed(1)}秒`
      : '—';

  return (
    <GameStatsPanel
      gamesPlayed={data?.gamesPlayed}
      onGamesPlayedChange={onGamesPlayedChange}
      isLoading={isPending}
      isError={isError}
      loadingLabel="加载你画我猜战绩"
      errorLabel="你画我猜战绩加载失败"
      emptyTitle="暂无你画我猜战绩"
      emptyDescription="完成一局符合结算条件的游戏后，这里会留下你的记录。"
    >
      {data !== undefined && (
        <>
          <div role="group" aria-label="猜中与作画被猜中比例">
            <div className="game-stats-bars">
              <GameStatsBar
                label="猜中"
                value={`${data.guessedRounds}/${data.guessRounds}回合`}
                numerator={data.guessedRounds}
                denominator={data.guessRounds}
              />
              <GameStatsBar
                label="作画猜中"
                value={`${data.guessedDrawingRounds}/${data.drawingRounds}回合`}
                numerator={data.guessedDrawingRounds}
                denominator={data.drawingRounds}
                tone="good"
              />
            </div>
          </div>
          <GameStatsGroup>
            <GameStatsRow label="猜词次数" value={`${data.guessAttempts}次`} />
            <GameStatsRow label="平均猜中用时" value={averageGuessTime} />
            <GameStatsRow label="累计得分" value={`${data.totalScore}分`} />
          </GameStatsGroup>
          <GameStatsReactionTotals
            flowers={data.flowersReceived}
            eggs={data.eggsReceived}
            tomatoes={data.tomatoesReceived}
          />
          <GameStatsNote>猜中率按回合计算；用时从作画开始计，仅统计猜中回合。</GameStatsNote>
        </>
      )}
    </GameStatsPanel>
  );
}
