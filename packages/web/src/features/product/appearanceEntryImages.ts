/**
 * Entry images of the appearance page, for the pages that link to it (settings, gacha, the login
 * dialog). The page opens on the avatar tab: the profile card's own avatar and the grid's
 * first-screen cells (`collectionGrid.ts`).
 */
import { getUnlockedAvatars } from '@game-judge/game-engine/product/rewards';
import { useMemo } from 'react';

import { avatarImageUrl, makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { useAuthContext, type User } from '@/contexts/AuthContext';
import { useCachedUserStats } from '@/features/account/queries/useUserStatsQuery';
import { useWarmImages } from '@/utils/useWarmImages';

import { COLLECTION_FIRST_SCREEN_CELLS } from './collectionGrid';
import { buildAvatarGridData } from './model/avatarGrid';

/**
 * The images the appearance page's first screen shows for `user` with `unlockedItems` (undefined
 * while the account's collection loads: the page then opens on its loading state).
 */
export function appearancePageEntryImages(
  user: User | null,
  unlockedItems: readonly string[] | undefined,
): readonly string[] {
  const readOnly = user === null || user.isAnonymous;
  if (!readOnly && unlockedItems === undefined) return [];
  const userId = user?.id ?? '';
  const grid = buildAvatarGridData(
    getUnlockedAvatars(unlockedItems ?? []),
    readOnly,
    user?.customAvatarUrl ?? null,
  ).slice(0, COLLECTION_FIRST_SCREEN_CELLS);
  const urls = [
    avatarImageUrl(userId, user?.avatarUrl ?? null),
    ...grid.map((item) => {
      switch (item.type) {
        case 'default':
          return null;
        case 'custom':
          return avatarImageUrl(userId, user?.customAvatarUrl ?? null);
        case 'avatar':
          return avatarImageUrl(userId, makeBuiltinAvatarUrl(item.avatarId));
      }
    }),
  ];
  return [...new Set(urls.filter((url) => url !== null))];
}

/** Warms the appearance page's entry images while a page that links to it is shown. */
export function useWarmAppearancePage(): void {
  const { user } = useAuthContext();
  const stats = useCachedUserStats();
  const unlockedItems = stats?.unlockedItems;
  const urls = useMemo(() => appearancePageEntryImages(user, unlockedItems), [user, unlockedItems]);
  useWarmImages(urls, 'appearance page entry');
}
