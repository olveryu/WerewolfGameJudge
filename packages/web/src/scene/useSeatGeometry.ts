import { useEffect } from 'react';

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
 * component unmounts or `mount` changes. `mount` is the effect's only dependency; callers memoize
 * it with `useCallback` so its own dependencies stay checked, and key any state they push into
 * the handle (opacity, suspended layers) on `mount` so a fresh handle receives it.
 *
 * This is a passive Effect, not a layout Effect: the tile and host refs often belong to ancestors
 * of the calling component, and React attaches an ancestor's ref only after its children's layout
 * Effects have run. A passive cleanup can run after the seat has left the document, so the watch
 * itself skips every callback while an element is detached or not rendered.
 */
export function useSeatGeometry(mount: () => SeatGeometryBinding): void {
  useEffect(() => {
    const { elements, host, align, dispose } = mount();
    const stopWatching = watchSeatGeometry(elements, host, align);
    align();
    return () => {
      stopWatching();
      dispose();
    };
  }, [mount]);
}
