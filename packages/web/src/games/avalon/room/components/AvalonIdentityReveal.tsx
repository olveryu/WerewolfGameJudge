/**
 * The Avalon identity reveal: the effective seat's own card (a takeover shows the bot's). Until
 * the view is on record the card stays and its key shows it is busy.
 */
import type { AvalonRoleId } from '@game-judge/game-engine/games/avalon/public';

import { IdentityRevealDialog } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { useRevealHold } from '@/features/room/components/identityReveal/useRevealHold';
import type { RoleViewing } from '@/features/room/controllers/useRoleViewing';
import { TESTIDS } from '@/testids';

import { toAvalonIdentityReveal } from '../../components/AvalonRoleCardAdapter';

const REVEAL_TEST_IDS = { dialog: TESTIDS.roleCardModal, name: TESTIDS.roleCardName } as const;

export function AvalonIdentityReveal({
  viewing,
  roleId,
  seat,
}: {
  readonly viewing: RoleViewing;
  /** The effective seat's role; null before the deal. */
  readonly roleId: AvalonRoleId | null;
  /** The effective seat; null while unseated. */
  readonly seat: number | null;
}) {
  const held = useRevealHold(viewing.isOpen, roleId, seat);
  if (held.content === null) return null;
  const reveal = toAvalonIdentityReveal(held.content.key);
  return (
    <IdentityRevealDialog
      open={held.open}
      entrance={viewing.entrance}
      role={reveal.role}
      art={reveal.art}
      face={reveal.face}
      gameType="avalon"
      seat={held.content.seat}
      acknowledgeBlocked={viewing.isPending || viewing.isConfirmationDisabled}
      onAcknowledge={viewing.close}
      onExitComplete={held.onExitComplete}
      testIds={REVEAL_TEST_IDS}
    />
  );
}
