import './AccountAvatar.css';

import type { ReactNode } from 'react';

import IconPersonCircleOutline from '~icons/ion/person-circle-outline';

import { ticketBadgeText } from '../ticketBadgeCount';
import { Avatar } from './Avatar';

/** Side of the account entry's avatar in px (Home and room headers). */
const ACCOUNT_AVATAR_SIZE = 36;

/**
 * Class of the element that carries an account entry (a link on Home, a button in a room): a
 * bare touch target around {@link AccountAvatar}, with no surface of its own.
 */
export const ACCOUNT_ENTRY_CLASS = 'account-entry';

interface AccountAvatarProps {
  /** The signed-in user; null shows a person glyph. */
  readonly user: { readonly id: string; readonly avatarUrl?: string | null } | null;
}

/** The signed-in user's avatar, or a person glyph: the face of every account entry. */
export function AccountAvatar({ user }: AccountAvatarProps) {
  if (user === null) return <IconPersonCircleOutline className="account-placeholder" aria-hidden />;
  return <Avatar userId={user.id} avatarUrl={user.avatarUrl ?? null} size={ACCOUNT_AVATAR_SIZE} />;
}

/**
 * The account entry drawn as a button (a room header opens settings in place): the bare touch
 * target around {@link AccountAvatar}; `children` is the badge laid over it.
 */
export function AccountEntryButton({
  user,
  onPress,
  testId,
  children,
}: AccountAvatarProps & {
  readonly onPress: () => void;
  readonly testId: string;
  readonly children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={ACCOUNT_ENTRY_CLASS}
      onClick={onPress}
      aria-label="设置"
      data-testid={testId}
    >
      <AccountAvatar user={user} />
      {children}
    </button>
  );
}

/** The gacha ticket count over an account entry; nothing while there are no tickets. */
export function AccountTicketBadge({ count }: { readonly count: number }) {
  const text = ticketBadgeText(count);
  if (text === null) return null;
  return (
    <span className="account-ticket-badge" aria-label={`${count} 张抽奖券`} role="img">
      {text}
    </span>
  );
}
