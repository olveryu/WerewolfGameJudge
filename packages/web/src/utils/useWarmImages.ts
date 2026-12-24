import { useEffect, useState } from 'react';

import {
  imageKey,
  type ImageSource,
  prepareImages,
  type Priority,
} from '@/platform/assets/preload';

/** Snapshot arrays are often rebuilt on every command. Only a changed manifest renews a lease. */
export function useWarmImages(
  sources: readonly ImageSource[],
  reason: string,
  level: Priority = 'next',
): void {
  const [manifest, setManifest] = useState(sources);
  if (
    manifest !== sources &&
    (manifest.length !== sources.length ||
      manifest.some(
        (item, index) =>
          sources[index] === undefined || imageKey(item) !== imageKey(sources[index]),
      ))
  ) {
    setManifest(sources);
  }
  useEffect(() => {
    if (!manifest.length) return;
    return prepareImages(manifest, reason, level).release;
  }, [manifest, reason, level]);
}
