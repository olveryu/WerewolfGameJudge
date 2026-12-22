/**
 * The game picker (`/games?purpose=`, `/games/:tier?purpose=`): the entry page's two boxes, which
 * games each purpose lists on each tier's shelf, and the images each page's first screen shows,
 * for the pages that link to it.
 */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { type GameBoxArt, gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import {
  gameConfigCreatePath,
  gameGuidePath,
  type GamePickerPurpose,
} from '@/features/navigation/model/gamePaths';
import { type ClientGameModeOption, GAME_CREATE_OPTIONS, GAME_MODE_OPTIONS } from '@/games/catalog';
import type { GameHomeTier } from '@/games/model/GameHome';
import type { ResponsiveImage } from '@/utils/corsImage';

export const GAME_PICKER_TIERS = ['main', 'mini'] as const satisfies readonly GameHomeTier[];

export function parseGamePickerTier(value: string | undefined): GameHomeTier {
  const tier = GAME_PICKER_TIERS.find((candidate) => candidate === value);
  if (tier === undefined) {
    throw new Error(`[FAIL-FAST] Unknown game picker tier "${String(value)}"`);
  }
  return tier;
}

export function parseGamePickerPurpose(value: string | null): GamePickerPurpose {
  if (value === 'create' || value === 'guide') return value;
  throw new Error(`[FAIL-FAST] Unsupported game picker purpose "${String(value)}"`);
}

export const GAME_PICKER_TITLE: Readonly<Record<GamePickerPurpose, string>> = {
  create: '创建游戏',
  guide: '选择游戏图鉴',
};

export const GAME_PICKER_TIER_TITLE: Readonly<Record<GameHomeTier, string>> = {
  main: '主游戏',
  mini: '小游戏',
};

export function gamePickerOptions(
  purpose: GamePickerPurpose,
  tier: GameHomeTier,
): readonly ClientGameModeOption[] {
  const options = purpose === 'create' ? GAME_CREATE_OPTIONS : GAME_MODE_OPTIONS;
  return options.filter((option) => option.tier === tier);
}

/** Where choosing a game on a shelf goes: its new room's configuration, or its guide. */
export function gamePickerTargetPath(purpose: GamePickerPurpose, gameType: GameType): string {
  return purpose === 'create' ? gameConfigCreatePath(gameType) : gameGuidePath(gameType, null);
}

/**
 * Where the game picker's boxes stand (GameCabinet.css, GameBox.css): the entry page's two boxes
 * (each a shelf of its own, filling the first screen), the main games' first box alone on the top
 * shelf at the shelf's width (hero), the other main games two to a shelf (half), and the mini games
 * three to a shelf (small).
 */
export type GameBoxSize = 'entry' | 'hero' | 'half' | 'small';

/** A shelf's column count: one (an entry box, the hero), two (half boxes) or three (small boxes). */
export type GameShelfColumns = 1 | 2 | 3;

export interface GamePickerShelf {
  readonly columns: GameShelfColumns;
  readonly size: Exclude<GameBoxSize, 'entry'>;
  readonly options: readonly ClientGameModeOption[];
}

/**
 * How a tier stands on its shelves: the main games' first game alone on the top shelf as the
 * widest box, the rest two to a row; the mini games three to a row. A narrower shelf takes fewer
 * columns (GameCabinet.css).
 */
export function gamePickerShelves(
  purpose: GamePickerPurpose,
  tier: GameHomeTier,
): readonly GamePickerShelf[] {
  const options = gamePickerOptions(purpose, tier);
  if (tier === 'mini') return [{ columns: 3, size: 'small', options }];
  const [first, ...rest] = options;
  if (first === undefined) throw new Error('[FAIL-FAST] The main games tier lists no game');
  return [
    { columns: 1, size: 'hero', options: [first] },
    { columns: 2, size: 'half', options: rest },
  ];
}

/**
 * A box picture's `sizes`: the width the box is laid out at. A shelf's boxes share its width, the
 * column (the viewport, capped at the 600px content width) less the page's side padding (2 × 20px),
 * the cabinet's margin (2 × 2px), side panels (2 × 14px) and bay padding (2 × 14px, an entry bay
 * 2 × 18px): 100px, an entry shelf 108px (theme/tokens.css «The game picker's cabinet»). Half
 * boxes stand two to a shelf from a 254px shelf (a 354px viewport), small boxes three from 277px
 * (377px) and two from 180px (280px), 14px apart; a box alone on such a shelf stands at 58% of it
 * (GameCabinet.css). An attribute cannot read custom properties or container queries, so the sums
 * are written here; gameShelfColumns.contract.test.ts holds them to the stylesheets and
 * e2e/visual/visual.spec.ts (expectGameBoxSizesMatchLayout) to the laid-out width.
 */
const SHELF = 'min(100vw, 600px) - 100px';
const ALONE = `calc((${SHELF}) * 0.58)`;
export const GAME_BOX_SIZES: Readonly<Record<GameBoxSize, string>> = {
  entry: 'calc(min(100vw, 600px) - 108px)',
  hero: `calc(${SHELF})`,
  half: `(width < 354px) ${ALONE}, calc((${SHELF} - 14px) / 2)`,
  small: `(width < 280px) ${ALONE}, (width < 377px) calc((${SHELF} - 14px) / 2), calc((${SHELF} - 28px) / 3)`,
};

/** A box picture as a box of `size` shows it: its candidates, `sizes` and intrinsic size. */
export interface GameBoxImage extends ResponsiveImage {
  readonly width: number;
  readonly height: number;
}

export function gameBoxImage(art: GameBoxArt, size: GameBoxSize): GameBoxImage {
  return {
    src: art.src,
    srcSet: art.srcSet,
    sizes: GAME_BOX_SIZES[size],
    width: art.width,
    height: art.height,
  };
}

const ENTRY_ART: Readonly<Record<GameHomeTier, GameBoxImage>> = {
  main: gameBoxImage(gameBoxArt('main'), 'entry'),
  mini: gameBoxImage(gameBoxArt('mini'), 'entry'),
};

/** One entry box per tier: the shelf it opens, how many games are on it, and its box. */
export interface GamePickerEntry {
  readonly tier: GameHomeTier;
  readonly label: string;
  readonly count: number;
  readonly art: GameBoxImage;
}

export function gamePickerEntries(purpose: GamePickerPurpose): readonly GamePickerEntry[] {
  return GAME_PICKER_TIERS.map((tier) => ({
    tier,
    label: GAME_PICKER_TIER_TITLE[tier],
    count: gamePickerOptions(purpose, tier).length,
    art: ENTRY_ART[tier],
  }));
}

/** First-screen images of the entry page: the two entry boxes. */
export function gamePickerEntryImages(purpose: GamePickerPurpose): readonly ResponsiveImage[] {
  return gamePickerEntries(purpose).map((entry) => entry.art);
}

/** First-screen images of a tier's shelves: every box on them (each tier fits one 390×844 screen). */
export function gamePickerTierEntryImages(
  purpose: GamePickerPurpose,
  tier: GameHomeTier,
): readonly ResponsiveImage[] {
  return gamePickerShelves(purpose, tier).flatMap((shelf) =>
    shelf.options.map((option) => gameBoxImage(option.boxArt, shelf.size)),
  );
}

/**
 * The covers of the guides a tier's guide shelf opens (GameRules shows the game's `artUrl`, not
 * its box): the shelf warms them, as no picture on it is the guide's cover. The create shelves
 * open configurations, which show no images.
 */
export function gamePickerGuideCovers(
  purpose: GamePickerPurpose,
  tier: GameHomeTier,
): readonly string[] {
  if (purpose === 'create') return [];
  return gamePickerOptions(purpose, tier).flatMap((option) =>
    option.artUrl === undefined ? [] : [option.artUrl],
  );
}
