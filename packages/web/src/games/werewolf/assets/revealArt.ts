/** Werewolf identities → the identity reveal's line art, card background and card portrait. */
import {
  Faction,
  getAllRoleIds,
  getRoleCard,
  getWerewolfShownRoleId,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import type { RolePortraitImage } from '@/components/RolePortrait';
import {
  getRevealBackground,
  getRevealLineart,
  getRevealPortrait,
  type RevealArt,
  type RevealAssetImage,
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

/**
 * A role's card scene by its faction: any role, a real identity under a disguise too (the judge's
 * introduction shows it), which has no line art of its own.
 */
export function getRoleRevealBackground(roleId: RoleId): RevealAssetImage {
  return getRevealBackground('werewolf', BACKGROUND_BY_FACTION[getRoleCard(roleId).faction]);
}

function resolveRevealArt(shownRoleId: RoleId): RevealArt {
  return {
    lineart: getRevealLineart('werewolf', shownRoleId),
    background: getRoleRevealBackground(shownRoleId),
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

/** Every shown identity's 1024px card portrait (a disguise shows its cover's), resolved at load. */
const REVEAL_PORTRAIT: ReadonlyMap<string, RolePortraitImage> = new Map(
  [...REVEAL_ART.keys()].map((roleId): [string, RolePortraitImage] => [
    roleId,
    getRevealPortrait('werewolf', roleId),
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

/** The dealt card's portrait of a shown identity; a real id under a disguise throws. */
export function getRevealCardPortrait(shownRoleId: string): RolePortraitImage {
  const portrait = REVEAL_PORTRAIT.get(shownRoleId);
  if (portrait === undefined) {
    throw new Error(`[FAIL-FAST] ${shownRoleId} is not a shown werewolf identity`);
  }
  return portrait;
}

/** The reveal art the public board can show, for the room preload (never the dealt identity). */
export function getBoardRevealArtUrls(templateRoles: readonly RoleId[]): readonly string[] {
  const shown = [...new Set(templateRoles.map(getWerewolfShownRoleId))];
  return toRevealArtUrls(shown.map(getRevealArt), shown.map(getRevealCardPortrait));
}
