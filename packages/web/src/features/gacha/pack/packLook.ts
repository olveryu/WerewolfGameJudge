/**
 * A pack's look and a common card's colour. The look is picked at random when
 * the pack appears, before the pack is opened: it is decoration only and says nothing about the
 * result. The cover portrait comes from the game catalog's role portraits, and the pack's name is
 * the game that portrait belongs to.
 */
import type { PackType, Rarity } from '@game-judge/game-engine/product/rewards';

import type { RolePortraitImage } from '@/components/RolePortrait';
import {
  type CommonCardColorId,
  GOLDEN_PACK_PALETTES,
  NORMAL_PACK_PALETTES,
  type PackPaletteId,
} from '@/features/gacha/gachaPalette';
import { GAME_ROLE_PORTRAITS } from '@/games/catalog';

export interface PackLook {
  readonly packType: PackType;
  readonly palette: PackPaletteId;
  readonly portrait: RolePortraitImage;
  /** The portrait's game, written on the pack. */
  readonly gameName: string;
}

function pickOne<T>(items: readonly T[], random: () => number, what: string): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) throw new Error(`[FAIL-FAST] No ${what} to pick from`);
  return item;
}

/** A random pack look for `packType`; the golden pack leaves out ochre (user 2026-12-04 13:44). */
export function pickPackLook(packType: PackType, random: () => number = Math.random): PackLook {
  const palettes = packType === 'golden' ? GOLDEN_PACK_PALETTES : NORMAL_PACK_PALETTES;
  const { image, displayName } = pickOne(GAME_ROLE_PORTRAITS, random, 'role portrait');
  return {
    packType,
    palette: pickOne(palettes, random, 'pack palette'),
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

/**
 * Common rewards come in ten colours (`…Red`, `…AmberEnter`, the catalog's ten patterns × ten
 * colours); each colour word maps to one of the five common card colours. Rewards without one
 * (common avatars, name styles) take a colour fixed by their id, so one item always wears the
 * same card.
 */
const COLOR_WORDS: ReadonlyArray<readonly [RegExp, CommonCardColorId]> = [
  [/Red|Pink/, 'wine'],
  [/Orange|Amber/, 'ochre'],
  [/Green/, 'moss'],
  [/Teal|Blue/, 'teal'],
  [/Indigo|Purple|Gray/, 'indigo'],
];
const COMMON_CARD_COLOR_IDS: readonly CommonCardColorId[] = [
  'moss',
  'wine',
  'indigo',
  'ochre',
  'teal',
];

export function commonCardColor(rewardId: string): CommonCardColorId {
  for (const [word, color] of COLOR_WORDS) if (word.test(rewardId)) return color;
  let hash = 0;
  for (let index = 0; index < rewardId.length; index++) {
    hash = (hash * 31 + rewardId.charCodeAt(index)) >>> 0;
  }
  const color = COMMON_CARD_COLOR_IDS[hash % COMMON_CARD_COLOR_IDS.length];
  if (color === undefined) throw new Error('[FAIL-FAST] No common card colour');
  return color;
}

/** The card colour attribute: common cards by item, the higher tiers by rarity. */
export function cardColorOf(rarity: Rarity, rewardId: string): CommonCardColorId | null {
  return rarity === 'common' ? commonCardColor(rewardId) : null;
}
