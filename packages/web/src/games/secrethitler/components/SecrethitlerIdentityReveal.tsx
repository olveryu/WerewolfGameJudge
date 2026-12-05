/**
 * The Secret Hitler identity reveal: the effective seat's own card (a takeover shows the bot's).
 * Until the view is on record the card stays and its key shows it is busy.
 */
import { RoleViewingReveal } from '@/features/room/components/identityReveal/RoleViewingReveal';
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
  return (
    <RoleViewingReveal
      viewing={viewing}
      identity={identity}
      seat={seat}
      toReveal={toSecrethitlerIdentityReveal}
      gameType="secrethitler"
      testIds={REVEAL_TEST_IDS}
    />
  );
}
