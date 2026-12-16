/**
 * The game picker's choices (`/games?purpose=`): which games each purpose lists in each tier, and
 * the images its first screen shows, for the pages that link to it.
 */
import { type ClientGameModeOption, GAME_CREATE_OPTIONS, GAME_MODE_OPTIONS } from '@/games/catalog';
import type { GameHomeTier } from '@/games/model/GameHome';

/** Creating a room lists the games Home does not create directly; the guide lists every game. */
export type GamePickerPurpose = 'create' | 'guide';

/** The tier the picker opens on. */
export const GAME_PICKER_FIRST_TIER: GameHomeTier = 'main';

export function gamePickerOptions(
  purpose: GamePickerPurpose,
  tier: GameHomeTier,
): readonly ClientGameModeOption[] {
  const options = purpose === 'create' ? GAME_CREATE_OPTIONS : GAME_MODE_OPTIONS;
  return options.filter((option) => option.tier === tier);
}

/**
 * The covers on the picker's first screen: the first tier's games, full-width cards that fill a
 * 390×844 screen (the mini tier opens after a tap).
 */
export function gamePickerEntryImages(purpose: GamePickerPurpose): readonly string[] {
  return gamePickerOptions(purpose, GAME_PICKER_FIRST_TIER).flatMap((option) =>
    option.artUrl === undefined ? [] : [option.artUrl],
  );
}
