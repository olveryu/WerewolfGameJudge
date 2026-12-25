import './SettingsPage.css';

import { Navigate, useParams } from 'react-router';

import { ScreenHeader } from '@/components/ScreenHeader';
import { Spinner } from '@/components/Spinner';
import { useAuthContext } from '@/contexts/AuthContext';
import { PlayerStats } from '@/features/account/PlayerStats';
import { DEFAULT_GAME_ACCOUNT_STATS_GAME_TYPE, gameAccountStatsSection } from '@/games/catalog';
import { TESTIDS } from '@/testids';

/** Only the initial game's cover is eager. Other games load on selection. */
export function statsPageEntryImages(): readonly string[] {
  const { src } = gameAccountStatsSection(DEFAULT_GAME_ACCOUNT_STATS_GAME_TYPE).banner;
  return src === undefined ? [] : [src];
}

/** Personal records, shared by the route and the room's settings subpage. */
export function StatsContent({ userId }: { readonly userId: string }) {
  return (
    <div className="stats-content panel-page-content" data-testid={TESTIDS.settingsStatsCard}>
      <PlayerStats key={userId} userId={userId} />
    </div>
  );
}

/** A direct visit needs the same registered viewer as the settings entry. */
export function StatsPage() {
  const { roomCode } = useParams();
  const { user, loading } = useAuthContext();
  const parentPath = roomCode === undefined ? '/settings' : `/settings/${roomCode}`;
  if (loading) return <Spinner label="加载账号" />;
  if (!user || user.isAnonymous) return <Navigate to={parentPath} replace />;
  return (
    <div className="settings-page">
      <ScreenHeader title="我的战绩" parentPath={parentPath} />
      <main>
        <StatsContent userId={user.id} />
      </main>
    </div>
  );
}
