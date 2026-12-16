/**
 * Entry images of the shard exchange page, for the page that links to it (gacha). The page opens
 * on the avatar tab, all rarities: its grid's first-screen cells (`collectionGrid.ts`).
 */
import { useMemo } from 'react';

import { avatarImageUrl, makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { useAuthContext } from '@/contexts/AuthContext';
import { useCachedUserStats } from '@/features/account/queries/useUserStatsQuery';
import { COLLECTION_FIRST_SCREEN_CELLS } from '@/features/product/collectionGrid';
import { useWarmImages } from '@/utils/useWarmImages';

import { buildExchangeItems } from './exchangeItems';

const NO_UNLOCKS: readonly string[] = [];

/**
 * The images the shard exchange page's first screen shows for `unlockedItems` (undefined while the
 * account's collection loads: the page then opens on its loading state).
 */
export function shardExchangePageEntryImages(
  unlockedItems: readonly string[] | undefined,
): readonly string[] {
  if (unlockedItems === undefined) return [];
  return buildExchangeItems('avatar', 'all', new Set(unlockedItems))
    .slice(0, COLLECTION_FIRST_SCREEN_CELLS)
    .flatMap(({ id }) => avatarImageUrl(id, makeBuiltinAvatarUrl(id)) ?? []);
}

/** Warms the shard exchange page's entry images while a page that links to it is shown. */
export function useWarmShardExchangePage(): void {
  const { user, loading } = useAuthContext();
  const stats = useCachedUserStats();
  // As the page: a guest's collection is empty; the stats query never runs for them.
  const isGuest = !loading && (user === null || user.isAnonymous);
  const unlockedItems = isGuest ? NO_UNLOCKS : stats?.unlockedItems;
  const urls = useMemo(() => shardExchangePageEntryImages(unlockedItems), [unlockedItems]);
  useWarmImages(urls, 'shard exchange page entry');
}
