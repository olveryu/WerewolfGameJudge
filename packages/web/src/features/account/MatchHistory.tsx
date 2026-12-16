import './MatchHistory.css';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { Button } from '@/components/Button';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { PanelOrSubpage } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { Spinner } from '@/components/Spinner';
import { useAuthContext } from '@/contexts/AuthContext';
import { useAuthenticatedQuery } from '@/features/auth/queries/useAuthenticatedQuery';
import type { ClientGameAccountStatsSection } from '@/games/catalog';
import { describeMatchResult, describeTeamResult } from '@/games/model/MatchResult';
import { TESTIDS } from '@/testids';
import IconChevronForward from '~icons/ion/chevron-forward';

import { fetchMatchDetail, fetchMatchHistory } from './services/matchHistory';

interface HistoryProps {
  readonly userId: string;
  readonly section: ClientGameAccountStatsSection;
}

interface ViewerProps extends HistoryProps {
  readonly viewerId: string;
}

const date = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function MatchMeta({
  completedAt,
  practice,
  playerCount,
}: {
  readonly completedAt: number;
  readonly practice: boolean;
  readonly playerCount: number;
}) {
  return (
    <span className="match-meta">
      <time dateTime={new Date(completedAt).toISOString()}>{date.format(completedAt)}</time>
      <span>{playerCount} 人局</span>
      {practice && <strong>练习局</strong>}
    </span>
  );
}

function Retry({ onRetry }: { readonly onRetry: () => Promise<unknown> }) {
  return (
    <div className="match-retry">
      <span role="status">加载失败</span>
      <Button variant="secondary" submit={{ key: 'retry', label: '重试', action: onRetry }}>
        重试
      </Button>
    </div>
  );
}

function MatchDetail({
  section,
  userId,
  viewerId,
  matchId,
}: ViewerProps & { readonly matchId: string }) {
  const { gameType, result } = section;
  const query = useAuthenticatedQuery({
    queryKey: ['matchHistory', viewerId, gameType, userId, matchId],
    queryFn: ({ signal }) => fetchMatchDetail(gameType, userId, matchId, signal),
    select: (match) => ({
      ...match,
      teamResult: describeTeamResult(result, match.players),
      players: match.players
        .map((player) => ({ ...player, description: describeMatchResult(result, player) }))
        .sort((a, b) => a.seat - b.seat),
    }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (query.isPending) return <Spinner label="加载对局详情" />;
  if (query.isError) return <Retry onRetry={() => query.refetch()} />;
  const { roomCode, completedAt, practice, players, teamResult } = query.data;
  return (
    <div className="match-history" data-testid={TESTIDS.matchHistoryDetail}>
      <strong>
        {section.displayName} · 房间号 {roomCode}
      </strong>
      <MatchMeta completedAt={completedAt} practice={practice} playerCount={players.length} />
      {teamResult && <strong>{teamResult}</strong>}
      <ol className="match-players" aria-label="参局玩家">
        {players.map((player) => (
          <li key={player.seat} data-target={player.isTarget}>
            <Avatar userId={`${matchId}:${player.seat}`} avatarUrl={player.avatarUrl} size={36} />
            <div className="match-summary">
              <strong>
                {player.seat + 1} 号 · {player.displayName || '匿名玩家'}
                {player.isSelf && '（我）'}
              </strong>
              {player.description}
            </div>
            {player.isTarget && <strong className="match-target">查看中</strong>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function MatchList({ section, userId, viewerId }: ViewerProps) {
  const { gameType, result } = section;
  const [matchId, setMatchId] = useState<string | null>(null);
  const query = useInfiniteQuery({
    queryKey: ['matchHistory', viewerId, gameType, userId],
    initialPageParam: null,
    queryFn: ({ pageParam, signal }: { pageParam: string | null; signal: AbortSignal }) =>
      fetchMatchHistory(gameType, userId, pageParam, signal),
    getNextPageParam: (page) => page.nextCursor,
    select: (data) =>
      data.pages.flatMap((page) =>
        page.items.map((item) => ({ ...item, description: describeMatchResult(result, item) })),
      ),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (query.isPending) return <Spinner label="加载历史对局" />;
  if (query.isError && !query.isFetchNextPageError)
    return <Retry onRetry={() => query.refetch()} />;
  return (
    <div className="match-history">
      {query.data?.length === 0 && <p>暂无对局记录</p>}
      {query.data?.map((item) => (
        <Pressable key={item.matchId} fullWidth onClick={() => setMatchId(item.matchId)}>
          <span className="match-entry" data-testid={TESTIDS.matchHistoryEntry(item.matchId)}>
            <span className="match-summary">
              <MatchMeta
                completedAt={item.completedAt}
                practice={item.practice}
                playerCount={item.playerCount}
              />
              <strong>
                {item.seat + 1} 号 {item.description}
              </strong>
            </span>
            <IconChevronForward aria-hidden />
          </span>
        </Pressable>
      ))}
      {query.isFetchNextPageError ? (
        <Retry onRetry={() => query.fetchNextPage()} />
      ) : (
        query.hasNextPage && (
          <Button
            variant="secondary"
            submit={{ key: 'more', label: '加载更多', action: () => query.fetchNextPage() }}
          >
            加载更多
          </Button>
        )
      )}
      <PanelOrSubpage
        open={matchId !== null}
        title="对局详情"
        height="expandable"
        unsavedChanges={null}
        onClose={() => setMatchId(null)}
        footer={null}
      >
        {matchId !== null && (
          <MatchDetail section={section} userId={userId} viewerId={viewerId} matchId={matchId} />
        )}
      </PanelOrSubpage>
    </div>
  );
}

export function MatchHistory({ section, userId }: HistoryProps) {
  const { user, loading } = useAuthContext();
  const keys = useKeyGroup('历史对局');
  if (loading) return <Spinner label="加载账号" />;
  if (!user || user.isAnonymous) return <p>请先在设置中注册或绑定账号，再查看历史对局。</p>;
  return (
    <KeyGroupProvider group={keys}>
      <MatchList
        key={`${user.id}:${userId}:${section.gameType}`}
        section={section}
        userId={userId}
        viewerId={user.id}
      />
    </KeyGroupProvider>
  );
}
