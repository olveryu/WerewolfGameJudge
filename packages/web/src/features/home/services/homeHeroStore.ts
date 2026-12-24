/** Which Home picture this page load shows, and which one was shown last, so the next differs. */

import { LAST_HOME_HERO_KEY } from '@/config/storageKeys';
import { type HomeHero, pickHomeHero } from '@/features/home/model/homeHero';
import { storage } from '@/platform/storage/localStorage';

/** Only a committed Home can set the picture for subsequent visits in this document. */
let thisLoad: HomeHero | undefined;

/**
 * This page load's picture: picked on Home's first render, among those other than the one
 * recorded last, then kept for the rest of the load (coming back to Home, switching tabs). A
 * load that never shows Home (a room link opened directly) picks nothing. A stored id no longer
 * in the list (a picture retired since) counts as nothing shown yet. Reads only: Home records
 * the picture with `rememberHomeHero` once it has been shown.
 */
export function homeHeroOfThisLoad(random: () => number): HomeHero {
  return thisLoad ?? pickHomeHero(random, storage.getString(LAST_HOME_HERO_KEY));
}

/** Records the picture Home showed, so the next opening shows another one. */
export function rememberHomeHero(hero: HomeHero): void {
  if (thisLoad === hero) return;
  storage.set(LAST_HOME_HERO_KEY, hero.id);
  thisLoad = hero;
}
