import { useQuery } from '@tanstack/react-query';

import {
  GameStatsGroup,
  GameStatsNote,
  GameStatsPanel,
  GameStatsReactionTotals,
  GameStatsRow,
} from '@/components/GameStatsPanel';
import { InkIcon } from '@/components/InkIcon';
import type { GameStatsProps } from '@/games/model/GameStatsProps';

import { drawbluffPublicStatsOptions } from '../services/drawbluffStats';

export const drawbluffMatchResult = {
  metrics: { correctGuesses: '猜中 {} 次', fooledPlayers: '骗过 {} 人' },
};

export function DrawbluffStatsPanel({ userId, onGamesPlayedChange }: GameStatsProps) {
  const { data, isPending, isError } = useQuery(drawbluffPublicStatsOptions(userId));
  return (
    <GameStatsPanel
      gamesPlayed={data?.gamesPlayed}
      onGamesPlayedChange={onGamesPlayedChange}
      isLoading={isPending}
      isError={isError}
      loadingLabel="加载画里有话战绩"
      errorLabel="画里有话战绩加载失败"
      emptyTitle="暂无画里有话战绩"
      emptyDescription="完成一局符合结算条件的游戏后，这里会留下你的记录。"
    >
      {data !== undefined && (
        <>
          {onGamesPlayedChange === undefined && (
            <GameStatsRow label="完成局数" value={`${data.gamesPlayed}局`} />
          )}
          <GameStatsRow
            illustration={<InkIcon name="target" />}
            label="猜中率"
            value={
              data.votesCast === 0
                ? '—'
                : `${((data.correctGuesses / data.votesCast) * 100).toFixed(1)}%`
            }
          />
          <GameStatsGroup>
            <GameStatsRow label="猜对次数" value={`${data.correctGuesses}次`} />
            <GameStatsRow label="有效猜测（含神猜）" value={`${data.votesCast}次`} />
          </GameStatsGroup>
          <GameStatsRow label="假答案骗到" value={`${data.fooledPlayers}人次`} />
          <GameStatsRow label="画作被猜对" value={`${data.drawingGuesses}人次`} />
          <GameStatsReactionTotals
            flowers={data.flowersReceived}
            eggs={data.eggsReceived}
            tomatoes={data.tomatoesReceived}
          />
          <GameStatsNote>仅记录符合真人门槛的正常终局。</GameStatsNote>
        </>
      )}
    </GameStatsPanel>
  );
}
