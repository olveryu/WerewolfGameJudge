import { useLayoutEffect } from 'react';

import { watchSeatGeometry } from '@/scene/watchSeatGeometry';

/** A scene handle bound to the DOM seat it follows. */
export interface SeatGeometryBinding {
  /** The seat tile first, then any other element the handle is measured against. */
  readonly elements: readonly [HTMLElement, ...HTMLElement[]];
  /** The scene host the handle draws into. */
  readonly host: HTMLElement;
  /** Measures the elements and moves the handle onto them. */
  readonly align: () => void;
  /** Tears the handle down. Runs after the geometry watch has stopped. */
  readonly dispose: () => void;
}

/**
 * Mounts a scene handle with `mount`, aligns it once and keeps it aligned to its seat until the
 * component unmounts or `mount` changes.
 *
 * Runs in the layout phase: the first measurement happens before paint, and on unmount React runs
 * the cleanup in the same commit that removes the seat, so no resize, scroll or DOM-change
 * callback can reach a seat that is already gone. `mount` is the effect's only dependency; callers
 * memoize it with `useCallback` so its own dependencies stay checked.
 */
export function useSeatGeometry(mount: () => SeatGeometryBinding): void {
  useLayoutEffect(() => {
    const { elements, host, align, dispose } = mount();
    const stopWatching = watchSeatGeometry(elements, host, align);
    align();
    return () => {
      stopWatching();
      dispose();
    };
  }, [mount]);
}
