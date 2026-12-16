/** Which Home picture this page load shows, and which one was shown last, so the next differs. */

import { LAST_HOME_HERO_KEY } from '@/config/storageKeys';
import { type HomeHeroId, isHomeHeroId, pickHomeHero } from '@/features/home/model/homeHero';
import { storage } from '@/platform/storage/localStorage';

/** This page load's picture, set on Home's first render; a reload starts over. */
let thisLoad: HomeHeroId | undefined;

/**
 * This page load's picture: picked on Home's first render, among those other than the one
 * recorded last, then kept for the rest of the load (coming back to Home, switching tabs). A
 * load that never shows Home (a room link opened directly) picks nothing. A stored id no longer
 * in the list (a picture retired since) counts as nothing shown yet. Reads only: Home records
 * the picture with `rememberHomeHero` once it has been shown.
 */
export function homeHeroOfThisLoad(random: () => number): HomeHeroId {
  if (thisLoad === undefined) {
    const stored = storage.getString(LAST_HOME_HERO_KEY);
    thisLoad = pickHomeHero(
      random,
      stored !== undefined && isHomeHeroId(stored) ? stored : undefined,
    );
  }
  return thisLoad;
}

/** Records the picture Home showed, so the next opening shows another one. */
export function rememberHomeHero(id: HomeHeroId): void {
  storage.set(LAST_HOME_HERO_KEY, id);
}
