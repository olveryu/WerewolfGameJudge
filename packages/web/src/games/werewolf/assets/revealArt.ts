/** Werewolf identities → the identity reveal's line art and card background. */
import {
  Faction,
  getAllRoleIds,
  getRoleCard,
  getWerewolfShownRoleId,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import {
  getRevealBackground,
  getRevealLineart,
  type RevealArt,
  toRevealArtUrls,
} from '@/features/room/components/identityReveal/revealAssets';

type WerewolfRevealBackgroundId = 'wolf' | 'god' | 'villager' | 'special';

/** The card's scene follows the shown identity's faction. */
const BACKGROUND_BY_FACTION: Readonly<Record<Faction, WerewolfRevealBackgroundId>> = {
  [Faction.Wolf]: 'wolf',
  [Faction.God]: 'god',
  [Faction.Villager]: 'villager',
  [Faction.Special]: 'special',
};

function resolveRevealArt(shownRoleId: RoleId): RevealArt {
  return {
    lineart: getRevealLineart('werewolf', shownRoleId),
    background: getRevealBackground(
      'werewolf',
      BACKGROUND_BY_FACTION[getRoleCard(shownRoleId).faction],
    ),
  };
}

/**
 * Every identity a werewolf card can show: a disguised role (`displayAs`) reveals as the role it
 * is shown as and has no art of its own. Resolved at load, so a missing file throws on start-up.
 */
const REVEAL_ART: ReadonlyMap<string, RevealArt> = new Map(
  [...new Set(getAllRoleIds().map(getWerewolfShownRoleId))].map((roleId) => [
    roleId,
    resolveRevealArt(roleId),
  ]),
);

/** The reveal art of a shown identity; a real id under a disguise is never shown and throws. */
export function getRevealArt(shownRoleId: string): RevealArt {
  const art = REVEAL_ART.get(shownRoleId);
  if (art === undefined) {
    throw new Error(`[FAIL-FAST] ${shownRoleId} is not a shown werewolf identity`);
  }
  return art;
}

/** The reveal art the public board can show, for the room preload (never the dealt identity). */
export function getBoardRevealArtUrls(templateRoles: readonly RoleId[]): readonly string[] {
  return toRevealArtUrls(
    [...new Set(templateRoles.map(getWerewolfShownRoleId))].map((roleId) => getRevealArt(roleId)),
  );
}
