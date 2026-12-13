import { Avatar } from '@/components/avatar/Avatar';

import type { DrawbluffPerson } from './drawbluffRevealModel';

/**
 * A player named on the reveal: a small avatar and the full name. The name wraps and is never
 * cut: this is where the reveal shows the artist's and authors' whole names on a touch screen.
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
