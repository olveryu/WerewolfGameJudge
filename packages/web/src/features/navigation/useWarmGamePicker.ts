/**
 * Warms the game picker's first-screen images while a page that opens it is shown. Each picker
 * page is pushed inside the page transition, and React holds that commit until the new page's
 * images are loaded, so cold images would stall the push: Home warms the entry page's two boxes,
 * the entry page the boxes of both tiers' shelves, and a guide shelf the covers of the guides it
 * opens.
 */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { useMemo } from 'react';

import type { GamePickerPurpose } from '@/features/navigation/model/gamePaths';
import { gameConfigImages } from '@/games/catalog';
import type { GameHomeTier } from '@/games/model/GameHome';
import { useWarmImages } from '@/utils/useWarmImages';

import {
  GAME_PICKER_TIERS,
  gamePickerEntryImages,
  gamePickerGuideCovers,
  gamePickerTierEntryImages,
} from './model/gamePicker';

/** `purposes` is the caller's constant list of the ways it opens the picker. */
export function useWarmGamePicker(purposes: readonly GamePickerPurpose[]): void {
  const images = useMemo(
    () => [...new Set(purposes.flatMap((purpose) => gamePickerEntryImages(purpose)))],
    [purposes],
  );
  useWarmImages(images, 'game picker entry');
  const shelves = useMemo(
    () =>
      purposes.flatMap((purpose) =>
        GAME_PICKER_TIERS.flatMap((tier) => gamePickerTierEntryImages(purpose, tier)),
      ),
    [purposes],
  );
  useWarmImages(shelves, 'game picker shelves', 'later');
}

/** The entry page warms the shelves its two boxes open. */
export function useWarmGamePickerTiers(purpose: GamePickerPurpose): void {
  const images = useMemo(
    () => GAME_PICKER_TIERS.flatMap((tier) => gamePickerTierEntryImages(purpose, tier)),
    [purpose],
  );
  useWarmImages(images, 'game picker shelves', 'current');
}

/** Warm the covers reachable in one tap: one open box or the entire guide shelf. */
export function useWarmGamePickerGuides(
  purpose: GamePickerPurpose,
  tier: GameHomeTier,
  selected: GameType | undefined,
): void {
  const urls = useMemo(
    () => gamePickerGuideCovers(purpose, tier, selected),
    [purpose, tier, selected],
  );
  useWarmImages(urls, 'game guide covers');
  useWarmImages(selected === undefined ? [] : gameConfigImages(selected), 'game config', 'current');
}
