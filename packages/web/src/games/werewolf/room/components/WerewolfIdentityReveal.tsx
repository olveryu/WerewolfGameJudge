/**
 * The werewolf identity reveal: the effective seat's own card (a takeover shows the bot's), its
 * shown identity and the dual-seer label. Until the view is on record the card stays and its key
 * shows it is busy.
 */
import type { RoleId } from '@game-judge/game-engine/games/werewolf/public';

import { RoleViewingReveal } from '@/features/room/components/identityReveal/RoleViewingReveal';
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
  return (
    <RoleViewingReveal
      viewing={viewing}
      identity={roleId}
      seat={seat}
      toReveal={(id) => toWerewolfIdentityReveal(id, seerLabelMap?.[id])}
      gameType="werewolf"
      testIds={REVEAL_TEST_IDS}
    />
  );
}
