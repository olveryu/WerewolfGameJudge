import { Avatar } from '@/components/avatar/Avatar';

import type { DrawbluffPerson } from './drawbluffRevealModel';

/**
 * A player named on the reveal: a small avatar and the name on one line, cut with an ellipsis
 * when the room around it runs out (the full name stays in the text for assistive technology).
 */
export function DrawbluffPersonTag({ person }: { readonly person: DrawbluffPerson }) {
  return (
    <span className="drawbluff-person">
      <span className="drawbluff-person-avatar" aria-hidden="true">
        <Avatar userId={person.avatar.seed} avatarUrl={person.avatar.url} size="fill" />
      </span>
      <span className="drawbluff-person-name">{person.displayName}</span>
    </span>
  );
}
