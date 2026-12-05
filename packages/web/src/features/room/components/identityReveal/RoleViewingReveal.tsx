/**
 * The identity reveal of a game on the shared viewing protocol (`useRoleViewing`): it holds the
 * effective seat's identity and seat through the exit, opens the one reveal with the entrance the
 * protocol froze, and keeps the card with a busy key while the view is being recorded or another
 * room command holds the lock. A game supplies only its adapter, its game type and its test ids.
 *
 * The undercover word card is not on this protocol (its round controls decide confirm or close
 * from the server's confirmed seats), so it keeps its own shell around `IdentityRevealDialog`.
 */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import type { RoleViewing } from '../../controllers/useRoleViewing';
import { IdentityRevealDialog, type IdentityRevealDialogProps } from './IdentityRevealDialog';
import { useRevealHold } from './useRevealHold';

/** What a game's adapter hands the reveal for one identity. */
export type IdentityRevealContent = Pick<IdentityRevealDialogProps, 'role' | 'art' | 'face'>;

export interface RoleViewingRevealProps<TIdentity> {
  readonly viewing: RoleViewing;
  /** The effective seat's identity; null before the deal. */
  readonly identity: TIdentity | null;
  /** The effective seat; null while unseated. */
  readonly seat: number | null;
  /** The game's adapter: the shown identity's card, art and face. */
  readonly toReveal: (identity: TIdentity) => IdentityRevealContent;
  readonly gameType: GameType;
  readonly testIds: IdentityRevealDialogProps['testIds'];
}

export function RoleViewingReveal<TIdentity>({
  viewing,
  identity,
  seat,
  toReveal,
  gameType,
  testIds,
}: RoleViewingRevealProps<TIdentity>) {
  const held = useRevealHold(viewing.isOpen, identity, seat);
  if (held.content === null) return null;
  const reveal = toReveal(held.content.key);
  return (
    <IdentityRevealDialog
      open={held.open}
      entrance={viewing.entrance}
      role={reveal.role}
      art={reveal.art}
      face={reveal.face}
      gameType={gameType}
      seat={held.content.seat}
      acknowledgeBlocked={viewing.isPending || viewing.isConfirmationDisabled}
      onAcknowledge={viewing.close}
      onExitComplete={held.onExitComplete}
      testIds={testIds}
    />
  );
}
