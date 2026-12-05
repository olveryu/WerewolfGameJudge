/** Seat pet selection (a concrete pet, none, or random) and the deterministic random pick. */

import { createSeededRng, randomIntInclusive } from '../../platform/random';
import { PET_IDS, type PetId } from './catalog';

export type PetSelection = PetId | 'none' | 'random';

export function resolveRandomPet(seed: string, previous?: PetId): PetId {
  const petCount = PET_IDS.length;
  let index = randomIntInclusive(0, petCount - 1, createSeededRng(seed));
  if (previous !== undefined && PET_IDS[index] === previous) {
    index = (index + 1) % petCount;
  }
  return PET_IDS[index]!;
}
