/**
 * A pack's cover portrait is picked at random when
 * the pack appears, before the pack is opened: it is decoration only and says nothing about the
 * result. The cover portrait comes from the game catalog's role portraits, and the pack's name is
 * the game that portrait belongs to.
 */
import type { PackType } from '@game-judge/game-engine/product/rewards';

import type { RolePortraitImage } from '@/components/RolePortrait';
import { GAME_ROLE_PORTRAITS } from '@/games/catalog';

export interface PackLook {
  readonly packType: PackType;
  readonly portrait: RolePortraitImage;
  /** The portrait's game, written on the pack. */
  readonly gameName: string;
}

function pickOne<T>(items: readonly T[], random: () => number, what: string): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) throw new Error(`[FAIL-FAST] No ${what} to pick from`);
  return item;
}

/** The portrait varies, but the pool determines the wrapper. */
export function pickPackLook(packType: PackType, random: () => number = Math.random): PackLook {
  const { image, displayName } = pickOne(GAME_ROLE_PORTRAITS, random, 'role portrait');
  return {
    packType,
    portrait: image,
    gameName: displayName,
  };
}

/**
 * The look each pack stack will show next. The gacha page is pushed inside the page transition,
 * which holds its commit until new images are loaded, so the pages that lead there warm this
 * look's portrait ahead of the visit. The page's stack shows the same look and retires it once
 * shown (`useStackLook`), so a page rendered after that draws, and warms, the look of the next
 * visit.
 */
const upcomingLooks = new Map<PackType, PackLook>();

/** The look the next `packType` stack shows: drawn once, then the same until it is retired. */
export function upcomingPackLook(packType: PackType): PackLook {
  const drawn = upcomingLooks.get(packType);
  if (drawn !== undefined) return drawn;
  const look = pickPackLook(packType);
  upcomingLooks.set(packType, look);
  return look;
}

/** Ends `look`'s turn as the upcoming look, if it still is; a later stack draws a new one. */
export function retirePackLook(look: PackLook): void {
  if (upcomingLooks.get(look.packType) === look) upcomingLooks.delete(look.packType);
}
