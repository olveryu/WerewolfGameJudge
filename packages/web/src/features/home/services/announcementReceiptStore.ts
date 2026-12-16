/** Local receipt for the product announcement shown at a given app version. */

import { LAST_SEEN_ANNOUNCEMENT_VERSION_KEY } from '@/config/storageKeys';
import { storage } from '@/platform/storage/localStorage';

function requireVersion(version: string): string {
  if (version.length === 0) throw new Error('[FAIL-FAST] Announcement version must not be empty');
  return version;
}

/** Whether the user already dismissed the announcement for `version`. */
export function hasSeenAnnouncement(version: string): boolean {
  const seenVersion = storage.getString(LAST_SEEN_ANNOUNCEMENT_VERSION_KEY);
  return seenVersion === undefined
    ? false
    : requireVersion(seenVersion) === requireVersion(version);
}

/** Records that the announcement for `version` has been seen. */
export function markAnnouncementSeen(version: string): void {
  storage.set(LAST_SEEN_ANNOUNCEMENT_VERSION_KEY, requireVersion(version));
}
