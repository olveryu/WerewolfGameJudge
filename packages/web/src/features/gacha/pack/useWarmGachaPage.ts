/**
 * Entry images of the gacha page, for the pages that link to it. The gacha page is pushed inside
 * the page transition, and React holds that commit until the new page's images are loaded, so a
 * cold cover portrait would stall the push. The page opens on the normal tab, whose stack shows
 * the upcoming normal look when there are normal packs to open; nothing else on its first screen
 * is an image.
 */
import type { GachaStatus, PackType } from '@game-judge/game-engine/product/rewards';
import { useMemo } from 'react';

import { useGachaStatusQuery } from '@/features/gacha/queries/useGachaQuery';
import { useWarmImages } from '@/utils/useWarmImages';

import { upcomingPackLook } from './packLook';

/** The pool the gacha page opens on; its upcoming look is the one the entry pages warm. */
export const ENTRY_PACK_TYPE: PackType = 'normal';

/** The images the gacha page's first screen shows for `status` (none until it is known). */
export function gachaPageEntryImages(status: GachaStatus | undefined): readonly string[] {
  if (status === undefined || status.normalPacks < 1) return [];
  return [upcomingPackLook(ENTRY_PACK_TYPE).portrait.url];
}

/** Warms the gacha page's entry images while the calling page that links to it is shown. */
export function useWarmGachaPage(): void {
  const { data: status } = useGachaStatusQuery();
  const urls = useMemo(() => gachaPageEntryImages(status), [status]);
  useWarmImages(urls, 'gacha page entry');
}
