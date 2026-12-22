import {
  type ForeheadPublicStats,
  getForeheadCard,
} from '@game-judge/game-engine/games/forehead/public';
import { useQuery } from '@tanstack/react-query';

import { GameStatsNote, GameStatsPanel, GameStatsRow } from '@/components/GameStatsPanel';
import type { GameStatsProps } from '@/games/model/GameStatsProps';
import type { MatchResult } from '@/games/model/MatchResult';

import { foreheadPublicStatsOptions, foreheadSettlementOptions } from '../services/foreheadStats';

/** One seat in the match history: its card, how it finished, then what it cost. */
export const foreheadMatchResult = {
  role: (cardId) => getForeheadCard(cardId).name,
  showOutcome: true,
  metrics: {
    rank: '第 {} 名',
    surrendered: '已认输',
    exited: '已退出',
    penalty: '累计 {} 💩',
    asks: '提问 {} 次',
    mistakes: '猜错 {} 次',
  },
} satisfies MatchResult;

/** 「—」 when there is no completed game to divide by. */
function average(total: number, games: number): string {
  return games === 0 ? '—' : `${(total / games).toFixed(1)}枚／局`;
}

function winRate({ wins, gamesPlayed }: ForeheadPublicStats): string {
  return gamesPlayed === 0 ? '—' : `${((wins / gamesPlayed) * 100).toFixed(1)}%`;
}

interface ForeheadStatsPanelProps extends GameStatsProps {
  /** When the viewer's own game that just ended counts for them: its end. Null otherwise. */
  readonly settlingGameEndedAt?: number | null;
}

export function ForeheadStatsPanel({
  userId,
  onGamesPlayedChange,
  settlingGameEndedAt = null,
}: ForeheadStatsPanelProps) {
  const settlement = useQuery(foreheadSettlementOptions(userId, settlingGameEndedAt));
  const isSettlementKnown = settlingGameEndedAt === null || !settlement.isPending;
  // Read after the settlement check: a game found there is already in these numbers.
  const { data, isPending, isError } = useQuery({
    ...foreheadPublicStatsOptions(userId),
    enabled: isSettlementKnown,
  });
  const isSyncing = settlement.data === false;
  const isZero = data?.gamesPlayed === 0;
  const penalty = data === undefined ? 0 : data.asks + data.mistakes;
  return (
    <GameStatsPanel
      gamesPlayed={data?.gamesPlayed}
      {...(onGamesPlayedChange === undefined
        ? {}
        : {
            onGamesPlayedChange: (gamesPlayed: number | null) =>
              onGamesPlayedChange(isSyncing && isZero ? null : gamesPlayed),
          })}
      isLoading={isPending}
      // A zero nobody could check against the game that just ended is unknown, not a zero.
      isError={isError || (isZero && settlement.isError)}
      loadingLabel="加载猜猜我是谁战绩"
      errorLabel="猜猜我是谁战绩加载失败"
      emptyTitle={isSyncing ? '战绩同步中' : '暂无猜猜我是谁战绩'}
      emptyDescription={
        isSyncing
          ? '刚结束的这一局写入后，会显示在这里。'
          : '在正式局里猜过一次并打到结束后，这里会留下你的记录。'
      }
    >
      {data !== undefined && (
        <>
          {isSyncing && <GameStatsNote>战绩同步中，还没有算上刚结束的这一局。</GameStatsNote>}
          {onGamesPlayedChange === undefined && (
            <GameStatsRow label="完成局数" value={`${data.gamesPlayed}局`} />
          )}
          <GameStatsRow label="猜中局数" value={`${data.solved}局`} />
          <GameStatsRow label="获胜局数" value={`${data.wins}局`} />
          <GameStatsRow label="胜率" value={winRate(data)} />
          <GameStatsRow label="提问" value={`${data.asks}次`} />
          <GameStatsRow label="猜错" value={`${data.mistakes}次`} />
          <GameStatsRow label="累计 💩" value={`${penalty}枚`} />
          <GameStatsRow label="平均每局 💩" value={average(penalty, data.gamesPlayed)} />
          <GameStatsNote>只记录猜过牌的正式局；含测试席或中途重开的局不计入。</GameStatsNote>
        </>
      )}
    </GameStatsPanel>
  );
}
