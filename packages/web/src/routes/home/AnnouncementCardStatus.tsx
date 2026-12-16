import { useUnreadFeedback } from '@/features/feedback/queries/useUnreadFeedback';

import { AnnouncementCardText } from './AnnouncementCardText';

/** The announcement tile with its unread-reply status; lazy so the probe stays out of the Home chunk. */
export function AnnouncementCardStatus({ onOpen }: { readonly onOpen: () => void }) {
  const { data: unreadCount, isError } = useUnreadFeedback();
  return <AnnouncementCardText onOpen={onOpen} unreadCount={unreadCount} statusFailed={isError} />;
}
