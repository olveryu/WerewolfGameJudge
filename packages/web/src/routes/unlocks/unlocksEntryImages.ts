/**
 * Entry images of the unlocks page, for the pages that link to it (settings, gacha). The page
 * opens on the avatar tab: its grid's first-screen cells (`collectionGrid.ts`), in the grid's order.
 */
import { AVATAR_IDS, getItemRarity } from '@game-judge/game-engine/product/rewards';
import { useMemo } from 'react';

import { avatarImageUrl, makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { compareUnlockedThenRarity } from '@/config/rarityVisual';
import { useAuthContext } from '@/contexts/AuthContext';
import { useCachedUserStats } from '@/features/account/queries/useUserStatsQuery';
import { COLLECTION_FIRST_SCREEN_CELLS } from '@/features/product/collectionGrid';
import { useWarmImages } from '@/utils/useWarmImages';

import { buildUnlockedSet } from './unlockItems';

const NO_UNLOCKS: readonly string[] = [];

/**
 * The images the unlocks page's first screen shows for `unlockedItems` (undefined while the
 * account's collection loads: the page then opens on its loading state). The avatar tab's order is
 * `buildUnlockItems`'s, without the display names it reads from the product UI.
 */
export function unlocksPageEntryImages(
  unlockedItems: readonly string[] | undefined,
): readonly string[] {
  if (unlockedItems === undefined) return [];
  const unlocked = buildUnlockedSet(unlockedItems);
  return AVATAR_IDS.map((id) => ({ id, unlocked: unlocked.has(id), rarity: getItemRarity(id) }))
    .sort(compareUnlockedThenRarity)
    .slice(0, COLLECTION_FIRST_SCREEN_CELLS)
    .flatMap(({ id }) => avatarImageUrl(id, makeBuiltinAvatarUrl(id)) ?? []);
}

/** Warms the unlocks page's entry images while a page that links to it is shown. */
export function useWarmUnlocksPage(): void {
  const { user, loading } = useAuthContext();
  const stats = useCachedUserStats();
  // As the page: guests see only the free items; the stats query never runs for them.
  const isGuest = !loading && (user === null || user.isAnonymous);
  const unlockedItems = isGuest ? NO_UNLOCKS : stats?.unlockedItems;
  const urls = useMemo(() => unlocksPageEntryImages(unlockedItems), [unlockedItems]);
  useWarmImages(urls, 'unlocks page entry');
}
