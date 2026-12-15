import { IconTile } from '@/components/IconTile';
import { TESTIDS } from '@/testids';
import IconMegaphoneOutline from '~icons/ion/megaphone-outline';

interface AnnouncementCardTextProps {
  readonly onOpen: () => void;
  /** Unread feedback replies: a red dot on the icon, the count read out with the label. */
  readonly unreadCount?: number;
  /** The reply status could not be read: said under the label unless unread replies are known. */
  readonly statusFailed?: boolean;
}

/** Home's 公告与反馈 tile; without a status it is the lazy fallback, before the status is known. */
export function AnnouncementCardText({
  onOpen,
  unreadCount = 0,
  statusFailed = false,
}: AnnouncementCardTextProps) {
  const unread = unreadCount > 0;
  return (
    <IconTile
      onClick={onOpen}
      data-testid={TESTIDS.homeAnnouncementButton}
      shape="tall"
      icon={<IconMegaphoneOutline aria-hidden />}
      mark={unread && <span className="home-tile-dot" aria-hidden />}
      label={
        <>
          公告与反馈
          {unread && <span className="visually-hidden">{` ${unreadCount} 条新回复`}</span>}
        </>
      }
      reason={statusFailed && !unread ? { text: '回复状态读取失败' } : undefined}
    />
  );
}
