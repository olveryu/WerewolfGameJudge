/**
 * Seat pet registry: one spec loader per catalog pet id (the id the player equips). Code is
 * statically imported; specs are prepared and cached on demand. The map is exhaustive; preparation checks the spec's id.
 */
import type { PetId } from '@game-judge/game-engine/product/rewards';

import type { DecorationSpec } from '@/scene/decoration';
import { cacheLoadByKey } from '@/utils/cacheLoad';

import { capsulePet } from './capsule';
import { cardSpritePet } from './cardSprite';
import { chainDragonPet } from './chainDragon';
import { crystalPet } from './crystal';
import { dicePet } from './dice';
import { filmBugPet } from './filmBug';
import { houndPet } from './hound';
import { inkPet } from './ink';
import { luckyStarPet } from './luckyStar';
import { meteorBuddyPet } from './meteorBuddy';
import { scratchCatPet } from './scratchCat';
import { sealBeastPet } from './sealBeast';
import { vortexEyePet } from './vortexEye';

const PET_LOADERS: Record<PetId, () => Promise<DecorationSpec>> = {
  fateDecree: async () => inkPet('fateDecree'),
  fateReweave: async () => inkPet('fateReweave'),
  oceanPearl: async () => inkPet('oceanPearl'),
  unfoldLandscape: async () => inkPet('unfoldLandscape'),
  moonPup: async () => inkPet('moonPup'),
  soulLantern: async () => inkPet('soulLantern'),
  sacredScarab: async () => inkPet('sacredScarab'),
  candleMothling: async () => inkPet('candleMothling'),
  porcelainDoll: async () => inkPet('porcelainDoll'),
  bellSprite: async () => inkPet('bellSprite'),
  apothecaryMouse: async () => inkPet('apothecaryMouse'),
  mossFawn: async () => inkPet('mossFawn'),
  silverStoat: async () => inkPet('silverStoat'),
  cinderTortoise: async () => inkPet('cinderTortoise'),
  roulette: async () => dicePet,
  roleHunt: async () => houndPet,
  scratch: async () => scratchCatPet,
  tarot: async () => crystalPet,
  gachaMachine: async () => capsulePet,
  cardPick: async () => cardSpritePet,
  sealBreak: async () => sealBeastPet,
  chainShatter: async () => chainDragonPet,
  fortuneWheel: async () => luckyStarPet,
  meteorStrike: async () => meteorBuddyPet,
  filmRewind: async () => filmBugPet,
  vortexCollapse: async () => vortexEyePet,
};

/**
 * The pet `id`, loaded once and shared (`cacheLoadByKey`, a stable promise for `use()`). Rejects
 * when preparation fails or the spec is registered under another id.
 */
export const loadPetSpec: (id: PetId) => Promise<DecorationSpec> = cacheLoadByKey((id: PetId) =>
  PET_LOADERS[id]().then((loaded) => {
    if (loaded.id !== id) {
      throw new Error(`Seat pet spec "${loaded.id}" is registered under "${id}"`);
    }
    return loaded;
  }),
);
