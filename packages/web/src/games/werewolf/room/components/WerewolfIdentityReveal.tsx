/**
 * The werewolf identity reveal: the effective seat's own card (a takeover shows the bot's), its
 * shown identity and the dual-seer label. Until the view is on record the card stays and its key
 * shows it is busy.
 */
import type { RoleId } from '@game-judge/game-engine/games/werewolf/public';

import { IdentityRevealDialog } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { useRevealHold } from '@/features/room/components/identityReveal/useRevealHold';
import type { RoleViewing } from '@/features/room/controllers/useRoleViewing';
import { toWerewolfIdentityReveal } from '@/games/werewolf/components/WerewolfRoleCardAdapter';
import { TESTIDS } from '@/testids';

const REVEAL_TEST_IDS = { dialog: TESTIDS.roleCardModal, name: TESTIDS.roleCardName } as const;

export function WerewolfIdentityReveal({
  viewing,
  roleId,
  seat,
  seerLabelMap,
}: {
  readonly viewing: RoleViewing;
  /** The effective seat's role; null before the deal. */
  readonly roleId: RoleId | null;
  /** The effective seat; null while unseated. */
  readonly seat: number | null;
  /** Labels for seer + mirrorSeer coexistence (from GameState). */
  readonly seerLabelMap: Readonly<Record<string, number>> | undefined;
}) {
  const held = useRevealHold(viewing.isOpen, roleId, seat);
  if (held.content === null) return null;
  const reveal = toWerewolfIdentityReveal(held.content.key, seerLabelMap?.[held.content.key]);
  return (
    <IdentityRevealDialog
      open={held.open}
      entrance={viewing.entrance}
      role={reveal.role}
      art={reveal.art}
      face={reveal.face}
      gameType="werewolf"
      seat={held.content.seat}
      acknowledgeBlocked={viewing.isPending || viewing.isConfirmationDisabled}
      onAcknowledge={viewing.close}
      onExitComplete={held.onExitComplete}
      testIds={REVEAL_TEST_IDS}
    />
  );
}
