import { useQuery } from '@tanstack/react-query';

import { useAuthContext, type User } from '@/contexts/AuthContext';
import type { UserStats } from '@/features/account/services/accountApi';
import { useAuthenticatedQuery } from '@/features/auth/queries/useAuthenticatedQuery';

import { userStatsOptions } from './accountQueryOptions';

const NO_UNLOCKS: readonly string[] = [];

/**
 * Current user's growth data (XP / level / unlocked items).
 *
 * Anonymous users and pending auth make no request; every screen shares one cache key.
 */
export function useUserStatsQuery() {
  const { user } = useAuthContext();
  return useAuthenticatedQuery(userStatsOptions(user?.id ?? null));
}

/**
 * The player's own unlocked items as the collection pages show them: none for guests and
 * anonymous accounts (their stats query never runs), undefined while auth or the stats load.
 */
export function ownUnlockedItems(
  auth: { readonly user: User | null; readonly loading: boolean },
  stats: UserStats | undefined,
): readonly string[] | undefined {
  if (!auth.loading && (auth.user === null || auth.user.isAnonymous)) return NO_UNLOCKS;
  return stats?.unlockedItems;
}

/**
 * `ownUnlockedItems` from the stats a screen has already loaded; makes no request. For warming
 * the images of pages that show the collection (`useWarmImages`).
 */
export function useCachedOwnUnlockedItems(): readonly string[] | undefined {
  const auth = useAuthContext();
  const stats = useQuery({ ...userStatsOptions(auth.user?.id ?? null), enabled: false });
  return ownUnlockedItems(auth, stats.data);
}
