/** Which Home picture was shown last, so the next opening shows another one. */

import { LAST_HOME_HERO_KEY } from '@/config/storageKeys';
import { type HomeHeroId, isHomeHeroId, pickHomeHero } from '@/features/home/model/homeHero';
import { storage } from '@/services/infra/localStorage';

/**
 * Picks this opening's picture and records it. A stored id no longer in the list (a picture
 * retired since) counts as nothing shown yet.
 */
export function takeHomeHero(random: () => number): HomeHeroId {
  const stored = storage.getString(LAST_HOME_HERO_KEY);
  const picked = pickHomeHero(
    random,
    stored !== undefined && isHomeHeroId(stored) ? stored : undefined,
  );
  storage.set(LAST_HOME_HERO_KEY, picked);
  return picked;
}
