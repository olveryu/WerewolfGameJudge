import './AccountAvatar.css';

import type { ReactNode } from 'react';

import IconPersonCircleOutline from '~icons/ion/person-circle-outline';

import { packBadgeText } from '../packBadgeCount';
import { Pressable } from '../Pressable';
import { Avatar } from './Avatar';

/** Side of the account entry's avatar in px (Home and room headers). */
const ACCOUNT_AVATAR_SIZE = 36;

/**
 * Class of the account entry's face (the Home link itself; the face inside the room's Pressable):
 * a bare touch target around {@link AccountAvatar}, with no surface of its own.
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
 * The account entry drawn as a press (a room header opens settings in place): the shared
 * {@link Pressable} around the same face as Home's link; `children` is the badge laid over it.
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
    <Pressable onClick={onPress} aria-label="设置" data-testid={testId}>
      <span className={ACCOUNT_ENTRY_CLASS}>
        <AccountAvatar user={user} />
        {children}
      </span>
    </Pressable>
  );
}

/**
 * The unopened card-pack count, over an account entry or Home's card-pack tile (the host places
 * it with `--pack-badge-top` / `--pack-badge-right`); nothing while there are no packs.
 */
export function PackCountBadge({ count }: { readonly count: number }) {
  const text = packBadgeText(count);
  if (text === null) return null;
  return (
    <span className="account-pack-badge" aria-label={`${count} 个未开卡包`} role="img">
      {text}
    </span>
  );
}
