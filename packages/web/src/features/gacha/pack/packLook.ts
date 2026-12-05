/**
 * A pack's look and a common card's colour. The look is picked at random when
 * the pack appears, before the draw returns: it is decoration only and says nothing about the
 * result. The cover portrait comes from the game catalog's role portraits, and the pack's name is
 * the game that portrait belongs to.
 */
import type { Rarity } from '@game-judge/game-engine/product/rewards';

import type { RolePortraitImage } from '@/components/RolePortrait';
import {
  type CommonCardColorId,
  GOLDEN_PACK_PALETTES,
  NORMAL_PACK_PALETTES,
  type PackPaletteId,
} from '@/features/gacha/gachaPalette';
import { GAME_ROLE_PORTRAITS } from '@/games/catalog';

export type PackPool = 'normal' | 'golden';

export interface PackLook {
  readonly pool: PackPool;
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

/** A random pack look for `pool`; the golden pool leaves out ochre (user 2026-12-04 13:44). */
export function pickPackLook(pool: PackPool, random: () => number = Math.random): PackLook {
  const palettes = pool === 'golden' ? GOLDEN_PACK_PALETTES : NORMAL_PACK_PALETTES;
  const { image, displayName } = pickOne(GAME_ROLE_PORTRAITS, random, 'role portrait');
  return {
    pool,
    palette: pickOne(palettes, random, 'pack palette'),
    portrait: image,
    gameName: displayName,
  };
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
