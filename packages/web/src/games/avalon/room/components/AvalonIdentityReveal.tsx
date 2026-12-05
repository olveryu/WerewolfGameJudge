/**
 * The Avalon identity reveal: the effective seat's own card (a takeover shows the bot's). Until
 * the view is on record the card stays and its key shows it is busy.
 */
import type { AvalonRoleId } from '@game-judge/game-engine/games/avalon/public';

import { RoleViewingReveal } from '@/features/room/components/identityReveal/RoleViewingReveal';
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
  return (
    <RoleViewingReveal
      viewing={viewing}
      identity={roleId}
      seat={seat}
      toReveal={toAvalonIdentityReveal}
      gameType="avalon"
      testIds={REVEAL_TEST_IDS}
    />
  );
}
