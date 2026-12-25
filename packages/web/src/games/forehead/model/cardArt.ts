/**
 * Bundled pictures: illustrated WebP cards and the tomato that marks a penalty.
 * assets/catalog.json records their provenance and checksums. The name on the card always comes
 * from the engine's catalog.
 */

import {
  FOREHEAD_THEMES,
  type ForeheadTheme,
  getForeheadDeck,
} from '@game-judge/game-engine/games/forehead/public';

import penaltyUrl from '../assets/penalty.svg?no-inline';

/**
 * Files stay separate from the app's code (`no-inline`). A room loads whole themes
 * (`getForeheadThemeArt`), the match history only the cards it lists.
 */
const files = import.meta.glob<string>('../assets/cards/*.webp', {
  eager: true,
  query: '?no-inline',
  import: 'default',
});

/** The picture that counts 🍅; it belongs to no pack. */
export const FOREHEAD_PENALTY_ART = penaltyUrl;

/** The picture of a card; a card without a file is a broken build. */
export function getForeheadCardArt(cardId: string): string {
  const url = files[`../assets/cards/${cardId}.webp`];
  if (url === undefined) throw new Error(`[FAIL-FAST] Forehead card ${cardId} has no picture`);
  return url;
}

const themeArt = new Map(
  FOREHEAD_THEMES.map((theme) => [
    theme,
    getForeheadDeck(theme).map((card) => getForeheadCardArt(card.id)),
  ]),
);

/**
 * Every picture of a theme, in pack order. A room warms the whole theme at once, so the requests
 * say nothing about who holds which card.
 */
export function getForeheadThemeArt(theme: ForeheadTheme): readonly string[] {
  const urls = themeArt.get(theme);
  if (urls === undefined) throw new Error(`[FAIL-FAST] Unknown Forehead theme ${theme}`);
  return urls;
}
