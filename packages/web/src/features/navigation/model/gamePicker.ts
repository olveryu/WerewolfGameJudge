/**
 * The game picker (`/games?purpose=`, `/games/:tier?purpose=`): the entry page's two boxes, which
 * games each purpose lists on each tier's shelf, and the images each page's first screen shows,
 * for the pages that link to it.
 */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import mainEntryArt640 from '@/assets/game-picker-entry/main-640.webp';
import mainEntryArt1088 from '@/assets/game-picker-entry/main-1088.webp';
import miniEntryArt640 from '@/assets/game-picker-entry/mini-640.webp';
import miniEntryArt1088 from '@/assets/game-picker-entry/mini-1088.webp';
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
 * The entry boxes' art is exported at 640 and 1088 wide (scripts/game-picker-entry/README.md).
 * `sizes` is the box face's width: the column (the viewport, capped at the 600px content width)
 * less the page's side padding, the cabinet's margin, sides and bay padding and the box's depth, 126px in
 * all (GameCabinet.css, GameBox.css). An attribute cannot read those custom properties, so the sum is
 * written here; e2e/visual/visual.spec.ts (expectEntryArtSizesMatchFaces) fails when the faces' laid-out
 * width drifts from it, at 390px and in the 600px column.
 */
const ENTRY_ART_SIZES = 'calc(min(100vw, 600px) - 126px)';

function entryArt(art640: string, art1088: string): ResponsiveImage {
  return { src: art640, srcSet: `${art640} 640w, ${art1088} 1088w`, sizes: ENTRY_ART_SIZES };
}

const ENTRY_ART: Readonly<Record<GameHomeTier, ResponsiveImage>> = {
  main: entryArt(mainEntryArt640, mainEntryArt1088),
  mini: entryArt(miniEntryArt640, miniEntryArt1088),
};

/** One entry box per tier: the shelf it opens, how many games are on it, and its art. */
export interface GamePickerEntry {
  readonly tier: GameHomeTier;
  readonly label: string;
  readonly count: number;
  readonly art: ResponsiveImage;
}

export function gamePickerEntries(purpose: GamePickerPurpose): readonly GamePickerEntry[] {
  return GAME_PICKER_TIERS.map((tier) => ({
    tier,
    label: GAME_PICKER_TIER_TITLE[tier],
    count: gamePickerOptions(purpose, tier).length,
    art: ENTRY_ART[tier],
  }));
}

/** First-screen images of the entry page: the two entry boxes' art. */
export function gamePickerEntryImages(purpose: GamePickerPurpose): readonly ResponsiveImage[] {
  return gamePickerEntries(purpose).map((entry) => entry.art);
}

/** First-screen images of a tier's shelf: every cover on it (each shelf fits one 390×844 screen). */
export function gamePickerTierEntryImages(
  purpose: GamePickerPurpose,
  tier: GameHomeTier,
): readonly string[] {
  return gamePickerOptions(purpose, tier).flatMap((option) =>
    option.artUrl === undefined ? [] : [option.artUrl],
  );
}
