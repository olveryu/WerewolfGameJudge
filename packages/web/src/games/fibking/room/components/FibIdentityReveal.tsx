/**
 * The FibKing identity reveal: a seated player's own card for the round (a takeover shows the
 * bot's), with the round's word in the left column. Visibility is trimmed by the server's
 * FibRoundView; this only presents it. The spectator's and the ended round's public view are not
 * a reveal: they open in the role introduction sheet.
 */
import type { FibRoundView } from '@game-judge/game-engine/games/fibking/public';

import { IdentityRevealDialog } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { useRevealHold } from '@/features/room/components/identityReveal/useRevealHold';
import type { RoleViewing } from '@/features/room/controllers/useRoleViewing';
import { TESTIDS } from '@/testids';

import { toFibIdentityReveal } from './FibRoleCardAdapter';

const REVEAL_TEST_IDS = {
  dialog: TESTIDS.fibIdentityModal,
  name: TESTIDS.fibIdentityRole,
} as const;

export function FibIdentityReveal({
  viewing,
  view,
  seat,
}: {
  readonly viewing: RoleViewing;
  /** The round as the effective seat sees it; null without a round. */
  readonly view: FibRoundView | null;
  /** The effective seat; null for a spectator. */
  readonly seat: number | null;
}) {
  const held = useRevealHold(viewing.isOpen, view, seat);
  if (held.content === null) return null;
  const reveal = toFibIdentityReveal(held.content.key);
  return (
    <IdentityRevealDialog
      open={held.open}
      entrance={viewing.entrance}
      role={reveal.role}
      art={reveal.art}
      face={reveal.face}
      gameType="fibking"
      seat={held.content.seat}
      acknowledgeBlocked={viewing.isPending || viewing.isConfirmationDisabled}
      onAcknowledge={viewing.close}
      onExitComplete={held.onExitComplete}
      testIds={REVEAL_TEST_IDS}
    />
  );
}
