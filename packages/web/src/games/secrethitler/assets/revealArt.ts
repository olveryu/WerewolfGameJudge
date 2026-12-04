/** Secret Hitler identities → the identity reveal's line art and card background. */
import {
  getSecrethitlerFaction,
  SECRETHITLER_ROLES,
  type SecrethitlerFaction,
} from '@game-judge/game-engine/games/secrethitler/public';

import {
  getRevealBackground,
  getRevealLineart,
  type RevealArt,
  toRevealArtUrls,
} from '@/features/room/components/identityReveal/revealAssets';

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

/** The reveal art of a Secret Hitler identity; an id no role has throws. */
export function getRevealArt(shownRoleId: string): RevealArt {
  const art = REVEAL_ART.get(shownRoleId);
  if (art === undefined) {
    throw new Error(`[FAIL-FAST] ${shownRoleId} is not a Secret Hitler identity`);
  }
  return art;
}

/** Every table deals all three roles, so the board is all of them. */
export function getBoardRevealArtUrls(): readonly string[] {
  return toRevealArtUrls([...REVEAL_ART.values()]);
}
