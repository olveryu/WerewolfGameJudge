/**
 * Warms the game picker's first-screen images while a page that opens it is shown. Each picker
 * page is pushed inside the page transition, and React holds that commit until the new page's
 * images are loaded, so cold images would stall the push: Home warms the entry page's two box
 * arts, and the entry page warms the covers of both tiers' shelves.
 */
import { useMemo } from 'react';

import type { GamePickerPurpose } from '@/features/navigation/model/gamePaths';
import { useWarmImages } from '@/utils/useWarmImages';

import {
  GAME_PICKER_TIERS,
  gamePickerEntryImages,
  gamePickerTierEntryImages,
} from './model/gamePicker';

/** `purposes` is the caller's constant list of the ways it opens the picker. */
export function useWarmGamePicker(purposes: readonly GamePickerPurpose[]): void {
  const images = useMemo(
    () => [...new Set(purposes.flatMap((purpose) => gamePickerEntryImages(purpose)))],
    [purposes],
  );
  useWarmImages(images, 'game picker entry');
}

/** The entry page warms the shelves its two boxes open. */
export function useWarmGamePickerTiers(purpose: GamePickerPurpose): void {
  const urls = useMemo(
    () => [
      ...new Set(GAME_PICKER_TIERS.flatMap((tier) => gamePickerTierEntryImages(purpose, tier))),
    ],
    [purpose],
  );
  useWarmImages(urls, 'game picker shelves');
}
