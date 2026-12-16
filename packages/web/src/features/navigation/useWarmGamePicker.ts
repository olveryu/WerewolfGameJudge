/**
 * Warms the game picker's first-screen covers while a page that opens it is shown. The picker is
 * pushed inside the page transition, and React holds that commit until the new page's images are
 * loaded, so cold covers would stall the push.
 */
import { useMemo } from 'react';

import { useWarmImages } from '@/utils/useWarmImages';

import { gamePickerEntryImages, type GamePickerPurpose } from './model/gamePicker';

/** `purposes` is the caller's constant list of the ways it opens the picker. */
export function useWarmGamePicker(purposes: readonly GamePickerPurpose[]): void {
  const urls = useMemo(
    () => [...new Set(purposes.flatMap((purpose) => gamePickerEntryImages(purpose)))],
    [purposes],
  );
  useWarmImages(urls, 'game picker entry');
}
