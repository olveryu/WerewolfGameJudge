/**
 * The FibKing identity reveal: a seated player's own card for the round (a takeover shows the
 * bot's), with the round's word in the left column. Visibility is trimmed by the server's
 * FibRoundView; this only presents it. The spectator's and the ended round's public view are not
 * a reveal: they open in the role introduction sheet.
 */
import type { FibRoundView } from '@game-judge/game-engine/games/fibking/public';

import { RoleViewingReveal } from '@/features/room/components/identityReveal/RoleViewingReveal';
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
  return (
    <RoleViewingReveal
      viewing={viewing}
      identity={view}
      seat={seat}
      toReveal={toFibIdentityReveal}
      gameType="fibking"
      testIds={REVEAL_TEST_IDS}
    />
  );
}
