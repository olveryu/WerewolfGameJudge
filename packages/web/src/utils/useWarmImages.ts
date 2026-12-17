import { useEffect, useRef } from 'react';

import { createCorsImage, type ResponsiveImage } from '@/utils/corsImage';
import { assetLog } from '@/utils/logger';

/**
 * Fetches and decodes images the user is about to see, at low priority, after the caller has
 * painted, and keeps each decoded image alive while the caller stays mounted. This is the one
 * image warm-up in the client:
 *
 * - A room warms the art its public board can show (never a player's secret assignment), so a
 *   card opens on decoded art.
 * - A page warms the entry images of the pages it navigates to. React holds a transition commit
 *   inside the page `<ViewTransition>` until the eager images it inserts have loaded (up to
 *   800ms, docs/DESIGN.md「Page changes」); a warmed image is already complete, so the page
 *   pushes at once.
 *
 * Images load in CORS mode through `createCorsImage`, like every `<img>` they warm, so the cached
 * copy is the one the shown image reuses (`utils/corsImage.ts`); a responsive image is warmed
 * with the page's `srcSet` and `sizes`, so the warmed candidate is the one the page shows.
 * A failed warm-up is a warning in the Asset log and is not retried while the caller stays
 * mounted; the image's own request still runs when it is shown.
 */
export function useWarmImages(
  sources: readonly (string | ResponsiveImage)[],
  reason: string,
): void {
  const warmed = useRef(new Map<string, HTMLImageElement>());

  useEffect(() => {
    for (const source of sources) {
      const url = typeof source === 'string' ? source : source.srcSet;
      if (warmed.current.has(url)) continue;
      const image = createCorsImage(source, 'low');
      warmed.current.set(url, image);
      void image.decode().catch((error: unknown) => {
        assetLog.warn('Image warm-up failed', { url, reason }, error);
      });
    }
  }, [sources, reason]);
}
