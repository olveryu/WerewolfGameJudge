/** Secret Hitler identities → the identity reveal's line art, card background and card portrait. */
import {
  getSecrethitlerFaction,
  SECRETHITLER_ROLES,
  type SecrethitlerFaction,
} from '@game-judge/game-engine/games/secrethitler/public';

import type { RolePortraitImage } from '@/components/RolePortrait';
import {
  getRevealBackground,
  getRevealLineart,
  getRevealPortrait,
  type RevealArt,
  toRevealArtUrls,
} from '@/features/room/components/identityReveal/revealAssets';

import { getBoardRolePortraits } from './roleAvatars';
import { SECRETHITLER_POLICY_IMAGES } from './secrethitlerPolicyImages';
import { SECRETHITLER_VOTE_IMAGES } from './secrethitlerVoteImages';

/** Every board can display all identities, ballots and policies. */
export function secrethitlerRoomImages(): readonly string[] {
  return [
    ...getBoardRolePortraits(),
    ...getBoardRevealArtUrls(),
    ...SECRETHITLER_VOTE_IMAGES,
    ...SECRETHITLER_POLICY_IMAGES,
  ];
}

/** The card's scene follows the identity's party (Hitler sits with the fascists). */
const BACKGROUND_BY_FACTION: Readonly<
  Record<SecrethitlerFaction, 'secrethitler-liberal' | 'secrethitler-fascist'>
> = {
  liberal: 'secrethitler-liberal',
  fascist: 'secrethitler-fascist',
};

/** Every Secret Hitler identity, resolved at load so a missing file throws on start-up. */
const REVEAL_ART: ReadonlyMap<string, RevealArt> = new Map(
  SECRETHITLER_ROLES.map((role): [string, RevealArt] => [
    role,
    {
      lineart: getRevealLineart('secrethitler', role),
      background: getRevealBackground(
        'secrethitler',
        BACKGROUND_BY_FACTION[getSecrethitlerFaction(role)],
      ),
    },
  ]),
);

/** Every Secret Hitler identity's 1024px card portrait, resolved at load like the art. */
const REVEAL_PORTRAIT: ReadonlyMap<string, RolePortraitImage> = new Map(
  [...REVEAL_ART.keys()].map((roleId): [string, RolePortraitImage] => [
    roleId,
    getRevealPortrait('secrethitler', roleId),
  ]),
);

/** The reveal art of a Secret Hitler identity; an id no role has throws. */
export function getRevealArt(shownRoleId: string): RevealArt {
  const art = REVEAL_ART.get(shownRoleId);
  if (art === undefined) {
    throw new Error(`[FAIL-FAST] ${shownRoleId} is not a Secret Hitler identity`);
  }
  return art;
}

/** The dealt card's portrait of a Secret Hitler identity; an id no role has throws. */
export function getRevealCardPortrait(shownRoleId: string): RolePortraitImage {
  const portrait = REVEAL_PORTRAIT.get(shownRoleId);
  if (portrait === undefined) {
    throw new Error(`[FAIL-FAST] ${shownRoleId} is not a Secret Hitler identity`);
  }
  return portrait;
}

/** Every table deals all three roles, so the board is all of them. */
function getBoardRevealArtUrls(): readonly string[] {
  return toRevealArtUrls([...REVEAL_ART.values()], [...REVEAL_PORTRAIT.values()]);
}
