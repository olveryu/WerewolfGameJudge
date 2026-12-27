import {
  type ForeheadPublicStats,
  getForeheadCard,
  parseForeheadPublicStats,
} from '@game-judge/game-engine/games/forehead/public';
import { useQuery } from '@tanstack/react-query';

import {
  GameStatsGroup,
  GameStatsNote,
  GameStatsPanel,
  GameStatsRow,
  GameStatsWinRate,
} from '@/components/GameStatsPanel';
import { getForeheadCardArt } from '@/games/forehead/model/cardArt';
import type { GameStatsProps } from '@/games/model/GameStatsProps';
import type { MatchResult } from '@/games/model/MatchResult';
import {
  type GameStatsRound,
  publicGameStatsWithSettlementOptions,
} from '@/games/model/publicGameStats';

/** One seat in the match history: its card, how it finished, then what it cost. */
export const foreheadMatchResult = {
  role: (cardId) => getForeheadCard(cardId).name,
  portrait: (cardId) => ({
    gameType: 'forehead',
    roleId: cardId,
    url: getForeheadCardArt(cardId),
  }),
  portraitIsPicture: true,
  showOutcome: true,
  metrics: {
    rank: '第 {} 名',
    // Only in the records of games played before giving up was removed.
    surrendered: '已认输',
    exited: '已退出',
    penalty: '累计 {} 枚罚签',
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
  readonly finishedRound?: GameStatsRound | null;
}

export function ForeheadStatsPanel({
  userId,
  onGamesPlayedChange,
  finishedRound = null,
}: ForeheadStatsPanelProps) {
  const stats = useQuery(
    publicGameStatsWithSettlementOptions(
      'forehead',
      userId,
      parseForeheadPublicStats,
      finishedRound,
    ),
  );
  const data = stats.data?.stats;
  const penalty = data === undefined ? 0 : data.asks + data.mistakes;
  return (
    <GameStatsPanel
      gamesPlayed={data?.gamesPlayed}
      onGamesPlayedChange={onGamesPlayedChange}
      isLoading={stats.isPending}
      isError={stats.isError}
      isSyncing={stats.data?.isSyncing ?? false}
      loadingLabel="加载猜猜我是谁战绩"
      errorLabel="猜猜我是谁战绩加载失败"
      emptyTitle="暂无猜猜我是谁战绩"
      emptyDescription="在正式局里猜过一次并打到结束后，这里会留下你的记录。"
    >
      {data !== undefined && (
        <>
          <GameStatsWinRate value={winRate(data)} />
          {onGamesPlayedChange === undefined && (
            <GameStatsRow label="完成局数" value={`${data.gamesPlayed}局`} />
          )}
          <GameStatsRow label="获胜局数" value={`${data.wins}局`} />
          <GameStatsGroup>
            <GameStatsRow label="猜中局数" value={`${data.solved}局`} />
            <GameStatsRow label="提问" value={`${data.asks}次`} />
            <GameStatsRow label="猜错" value={`${data.mistakes}次`} />
          </GameStatsGroup>
          <GameStatsRow label="累计罚签" value={`${penalty}枚`} />
          <GameStatsRow label="平均每局罚签" value={average(penalty, data.gamesPlayed)} />
          <GameStatsNote>只记录猜过牌的正式局；含测试席或中途重开的局不计入。</GameStatsNote>
        </>
      )}
    </GameStatsPanel>
  );
}
