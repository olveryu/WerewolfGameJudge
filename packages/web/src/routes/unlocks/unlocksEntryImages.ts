/**
 * Entry images of the unlocks page, for the pages that link to it (settings, gacha). The page
 * opens on the avatar tab: its grid's first-screen cells (`collectionGrid.ts`), in the grid's order.
 */
import { useMemo } from 'react';

import { avatarImageUrl, makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { useCachedOwnUnlockedItems } from '@/features/account/queries/useUserStatsQuery';
import { COLLECTION_FIRST_SCREEN_CELLS } from '@/features/product/collectionGrid';
import { useWarmImages } from '@/utils/useWarmImages';

import { buildUnlockedSet, orderUnlockIds } from './unlockItems';

/**
 * The images the unlocks page's first screen shows for `unlockedItems` (undefined while the
 * account's collection loads: the page then opens on its loading state).
 */
export function unlocksPageEntryImages(
  unlockedItems: readonly string[] | undefined,
): readonly string[] {
  if (unlockedItems === undefined) return [];
  return orderUnlockIds('avatar', buildUnlockedSet(unlockedItems))
    .slice(0, COLLECTION_FIRST_SCREEN_CELLS)
    .flatMap((id) => avatarImageUrl(id, makeBuiltinAvatarUrl(id)) ?? []);
}

/** Warms the unlocks page's entry images while a page that links to it is shown. */
export function useWarmUnlocksPage(): void {
  const unlockedItems = useCachedOwnUnlockedItems();
  const urls = useMemo(() => unlocksPageEntryImages(unlockedItems), [unlockedItems]);
  useWarmImages(urls, 'unlocks page entry');
}
