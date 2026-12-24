import './MatchHistory.css';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { GameCover } from '@/components/GameCover';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { PanelOrSubpage } from '@/components/PanelDialog';
import { Spinner } from '@/components/Spinner';
import { useAuthContext } from '@/contexts/AuthContext';
import { useAuthenticatedQuery } from '@/features/auth/queries/useAuthenticatedQuery';
import type { ClientGameAccountStatsSection } from '@/games/catalog';
import { TESTIDS } from '@/testids';

import { MatchCard, MatchRecentForm } from './MatchCard';
import { MatchDetail } from './MatchDetail';
import { fetchMatchDetail, fetchMatchHistory } from './services/matchHistory';

interface HistoryProps {
  readonly userId: string;
  readonly section: ClientGameAccountStatsSection;
}

interface ViewerProps extends HistoryProps {
  readonly viewerId: string;
}

function Retry({ onRetry }: { readonly onRetry: () => Promise<unknown> }) {
  return (
    <div className="match-retry">
      <span role="alert">战绩加载失败</span>
      <Button variant="secondary" submit={{ key: 'retry', label: '重试', action: onRetry }}>
        重试
      </Button>
    </div>
  );
}

function MatchDetailLoader({
  section,
  userId,
  viewerId,
  matchId,
}: ViewerProps & { readonly matchId: string }) {
  const { gameType } = section;
  const query = useAuthenticatedQuery({
    queryKey: ['matchHistory', viewerId, gameType, userId, matchId],
    queryFn: ({ signal }) => fetchMatchDetail(gameType, userId, matchId, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (query.isPending) return <Spinner label="加载对局详情" />;
  if (query.isError) return <Retry onRetry={() => query.refetch()} />;
  return <MatchDetail section={section} match={query.data} />;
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
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (query.isPending) return <Spinner label="加载历史对局" />;
  if (query.isError && !query.isFetchNextPageError)
    return <Retry onRetry={() => query.refetch()} />;
  const pages = query.data.pages;
  const [firstPage] = pages;
  if (firstPage === undefined) throw new Error('[FAIL-FAST] A settled history query has no page');
  const items = pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <div className="match-empty" data-testid={TESTIDS.matchHistoryEmpty}>
        <GameCover media={section.media} className="match-empty-cover" />
        <p>还没有{section.displayName}对局</p>
      </div>
    );
  }
  return (
    <div className="match-history">
      <MatchRecentForm result={result} items={firstPage.items} />
      <ol className="match-list" aria-label="历史对局">
        {items.map((item) => (
          <li key={item.matchId}>
            <MatchCard
              media={section.media}
              result={result}
              item={item}
              onOpen={() => setMatchId(item.matchId)}
            />
          </li>
        ))}
      </ol>
      {query.isFetchNextPageError ? (
        <Retry onRetry={() => query.fetchNextPage()} />
      ) : (
        query.hasNextPage && (
          <Button
            variant="secondary"
            data-testid={TESTIDS.matchHistoryMore}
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
          <MatchDetailLoader
            section={section}
            userId={userId}
            viewerId={viewerId}
            matchId={matchId}
          />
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
