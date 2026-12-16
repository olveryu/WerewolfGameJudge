/**
 * Warms the game picker's first-screen covers while a page that opens it is shown. The picker is
 * pushed inside the page transition, and React holds that commit until the new page's images are
 * loaded, so cold covers would stall the push.
 */
import { useWarmImages } from '@/utils/useWarmImages';

import { gamePickerEntryImages, type GamePickerPurpose } from './model/gamePicker';

export function useWarmGamePicker(purposes: readonly GamePickerPurpose[]): void {
  useWarmImages(
    [...new Set(purposes.flatMap((purpose) => gamePickerEntryImages(purpose)))],
    'game picker entry',
  );
}
