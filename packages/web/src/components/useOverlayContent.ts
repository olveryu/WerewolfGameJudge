import { useState } from 'react';

/** What a caller hands to an overlay whose content comes from a value that clears on close. */
export interface OverlayContent<T> {
  /** The open value, else the last one while the overlay plays its exit; null once it has left. */
  readonly content: T | null;
  /** The overlay's `open`. */
  readonly open: boolean;
  /** The overlay's `onExitComplete`: the held content is released once the exit has played. */
  readonly onExitComplete: () => void;
}

/**
 * Overlays are controlled: the caller passes `open` and the dialog's presence keeps the surface
 * mounted while its exit plays. A caller whose content comes from a value that clears when the
 * overlay closes (the selected item, the open record) holds the last value here, so the surface
 * leaves showing what it showed instead of emptying first; rendering the overlay only while
 * `content` is set also gives each opening fresh state. `value` must keep its identity when this
 * component re-renders (state, a prop, a memoised value): one composed during this render would
 * be held again on every render. A flag (`isOpen || null`) holds an opening whose content the
 * surface reads live. Reopening, or another value, during the exit shows the new value at once;
 * nothing waits on the exit to tell the caller anything.
 */
export function useOverlayContent<T>(value: T | null): OverlayContent<T> {
  const [held, setHeld] = useState<T | null>(value);
  if (value !== null && value !== held) setHeld(value);
  return {
    content: value ?? held,
    open: value !== null,
    onExitComplete: () => setHeld(null),
  };
}
