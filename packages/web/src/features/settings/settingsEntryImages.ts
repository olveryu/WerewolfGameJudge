/**
 * Entry images of the settings page, for the pages that link to it. Settings is pushed inside the
 * page transition, and React holds that commit until the new page's images are loaded. Its first
 * screen shows the user's avatar and a fan of collection portraits.
 */
import { useMemo } from 'react';

import { avatarImageUrl, pickHandDrawnAvatarUrls } from '@/components/avatar/avatarSources';
import type { User } from '@/contexts/AuthContext';
import { useWarmImages } from '@/utils/useWarmImages';

/** Five prints, evenly spaced through the hand-drawn catalog. */
export const SETTINGS_TEASER_AVATAR_URLS = pickHandDrawnAvatarUrls(5);

function avatarImage(userId: string, avatarUrl: string | null): readonly string[] {
  const url = avatarImageUrl(userId, avatarUrl);
  return url === null ? [] : [url];
}

/** The images the settings page's first screen shows for `user`. */
export function settingsPageEntryImages(user: User): readonly string[] {
  return [
    ...avatarImage(user.id, user.avatarUrl),
    ...SETTINGS_TEASER_AVATAR_URLS.flatMap((url) => avatarImage(url, url)),
  ];
}

/** Warms the settings page's entry images while a page that links to it is shown. */
export function useWarmSettingsPage(user: User | null): void {
  const urls = useMemo(() => (user === null ? [] : settingsPageEntryImages(user)), [user]);
  useWarmImages(urls, 'settings page entry');
}
