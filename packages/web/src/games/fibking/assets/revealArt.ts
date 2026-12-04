/** Fibking identities → the identity reveal's line art and card background. */
import { type FibRole } from '@game-judge/game-engine/games/fibking/public';

import {
  getRevealBackground,
  getRevealLineart,
  type RevealArt,
  toRevealArtUrls,
} from '@/features/room/components/identityReveal/revealAssets';

function resolveRevealArt(role: FibRole): RevealArt {
  return {
    lineart: getRevealLineart('fibking', role),
    background: getRevealBackground('fibking', 'fibking'),
  };
}

/**
 * Every fibking role (the record's type keeps it exhaustive), all on the one scene. Resolved at
 * load, so a missing file throws on start-up.
 */
const REVEAL_ART: Readonly<Record<FibRole, RevealArt>> = {
  guesser: resolveRevealArt('guesser'),
  honest: resolveRevealArt('honest'),
  fibber: resolveRevealArt('fibber'),
};

function isFibRole(roleId: string): roleId is FibRole {
  return Object.hasOwn(REVEAL_ART, roleId);
}

/** The reveal art of a fibking role; an id no role has throws. */
export function getRevealArt(shownRoleId: string): RevealArt {
  if (!isFibRole(shownRoleId)) {
    throw new Error(`[FAIL-FAST] ${shownRoleId} is not a fibking role`);
  }
  return REVEAL_ART[shownRoleId];
}

/** Every round deals all three roles, so the board is all of them. */
export function getBoardRevealArtUrls(): readonly string[] {
  return toRevealArtUrls(Object.values(REVEAL_ART));
}
