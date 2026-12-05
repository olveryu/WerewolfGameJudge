/**
 * The Secret Hitler identity reveal: the effective seat's own card (a takeover shows the bot's).
 * Until the view is on record the card stays and its key shows it is busy.
 */
import { IdentityRevealDialog } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { useRevealHold } from '@/features/room/components/identityReveal/useRevealHold';
import type { RoleViewing } from '@/features/room/controllers/useRoleViewing';
import { TESTIDS } from '@/testids';

import { toSecrethitlerIdentityReveal } from './SecrethitlerRoleCardAdapter';

const REVEAL_TEST_IDS = { dialog: TESTIDS.roleCardModal, name: TESTIDS.roleCardName } as const;

export function SecrethitlerIdentityReveal({
  viewing,
  identity,
  seat,
}: {
  readonly viewing: RoleViewing;
  /** The effective seat's identity; null before the deal. */
  readonly identity: string | null;
  /** The effective seat; null while unseated. */
  readonly seat: number | null;
}) {
  const held = useRevealHold(viewing.isOpen, identity, seat);
  if (held.content === null) return null;
  const reveal = toSecrethitlerIdentityReveal(held.content.key);
  return (
    <IdentityRevealDialog
      open={held.open}
      entrance={viewing.entrance}
      role={reveal.role}
      art={reveal.art}
      face={reveal.face}
      gameType="secrethitler"
      seat={held.content.seat}
      acknowledgeBlocked={viewing.isPending || viewing.isConfirmationDisabled}
      onAcknowledge={viewing.close}
      onExitComplete={held.onExitComplete}
      testIds={REVEAL_TEST_IDS}
    />
  );
}
