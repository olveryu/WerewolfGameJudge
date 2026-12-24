/** Fibking identities → the identity reveal's line art, card background and card portrait. */
import { type FibRole } from '@game-judge/game-engine/games/fibking/public';

import type { RolePortraitImage } from '@/components/RolePortrait';
import {
  getRevealBackground,
  getRevealLineart,
  getRevealPortrait,
  type RevealArt,
  type RevealAssetImage,
  toRevealArtUrls,
} from '@/features/room/components/identityReveal/revealAssets';

import { FIBKING_ROLE_PORTRAITS } from './roleAvatars';

/** All three identities are possible for every public board. */
export function fibRoomImages(): readonly string[] {
  return [...FIBKING_ROLE_PORTRAITS, ...getBoardRevealArtUrls()];
}

/** The one scene every fibking card stands in: the own reveal, an introduction, the public view. */
export const FIB_REVEAL_BACKGROUND: RevealAssetImage = getRevealBackground('fibking', 'fibking');

function resolveRevealArt(role: FibRole): RevealArt {
  return {
    lineart: getRevealLineart('fibking', role),
    background: FIB_REVEAL_BACKGROUND,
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

/** Every fibking role's 1024px card portrait, resolved at load like the art. */
const REVEAL_PORTRAIT: ReadonlyMap<string, RolePortraitImage> = new Map(
  Object.keys(REVEAL_ART).map((roleId): [string, RolePortraitImage] => [
    roleId,
    getRevealPortrait('fibking', roleId),
  ]),
);

/** The dealt card's portrait of a fibking role; an id no role has throws. */
export function getRevealCardPortrait(shownRoleId: string): RolePortraitImage {
  const portrait = REVEAL_PORTRAIT.get(shownRoleId);
  if (portrait === undefined) {
    throw new Error(`[FAIL-FAST] ${shownRoleId} is not a fibking role`);
  }
  return portrait;
}

/** Every round deals all three roles, so the board is all of them. */
export function getBoardRevealArtUrls(): readonly string[] {
  return toRevealArtUrls(Object.values(REVEAL_ART), [...REVEAL_PORTRAIT.values()]);
}
