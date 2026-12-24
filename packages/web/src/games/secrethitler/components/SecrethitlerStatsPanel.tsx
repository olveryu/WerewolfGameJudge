import { useQuery } from '@tanstack/react-query';

import {
  GameStatsBar,
  GameStatsNote,
  GameStatsPanel,
  GameStatsRow,
} from '@/components/GameStatsPanel';
import type { GameStatsProps } from '@/games/model/GameStatsProps';

import { getRolePortrait } from '../assets/roleAvatars';
import { secrethitlerPublicStatsOptions } from '../services/secrethitlerStats';
import { getSecrethitlerIdentityName } from './SecrethitlerRoleCardAdapter';

export const secrethitlerMatchResult = {
  role: getSecrethitlerIdentityName,
  portrait: getRolePortrait,
  teams: {
    liberal: { label: '自由派', tone: 'good' },
    fascist: { label: '法西斯', tone: 'evil' },
  },
  showOutcome: true,
} as const;

export function SecrethitlerStatsPanel({ userId, onGamesPlayedChange }: GameStatsProps) {
  const { data, isPending, isError } = useQuery(secrethitlerPublicStatsOptions(userId));
  return (
    <GameStatsPanel
      gamesPlayed={data?.gamesPlayed}
      onGamesPlayedChange={onGamesPlayedChange}
      isLoading={isPending}
      isError={isError}
      loadingLabel="加载秘密希特勒战绩"
      errorLabel="秘密希特勒战绩加载失败"
      emptyTitle="暂无秘密希特勒战绩"
      emptyDescription="完成一局符合结算条件的游戏后，这里会留下你的记录。"
    >
      {data !== undefined && (
        <>
          {onGamesPlayedChange === undefined && (
            <GameStatsRow label="完成局数" value={`${data.gamesPlayed}局`} />
          )}
          <div className="game-stats-bars ink-card">
            <GameStatsBar
              label="自由派胜场"
              winRateLabel="自由派胜率"
              numerator={data.liberalWins}
              denominator={data.gamesPlayed}
              value={`${data.liberalWins}场`}
              tone="good"
            />
            <GameStatsBar
              label="法西斯胜场"
              winRateLabel="法西斯胜率"
              numerator={data.fascistWins}
              denominator={data.gamesPlayed}
              value={`${data.fascistWins}场`}
              tone="evil"
            />
          </div>
          <GameStatsNote>胜率以正常完成局数为分母，被处决玩家仍按开局阵营计胜。</GameStatsNote>
        </>
      )}
    </GameStatsPanel>
  );
}
