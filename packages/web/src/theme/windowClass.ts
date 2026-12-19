/**
 * The player app's window classes, Material 3's window size classes: the only viewport
 * breakpoints. Script compares `useViewportWidth()` against these names; a stylesheet writes the
 * number and `windowClass.test.ts` checks every viewport media query against this module or its
 * registered content thresholds.
 *
 * Layout adapts inside one arrangement: a room scrolls its seat column and sizes media to its
 * container, so a short window scrolls instead of switching layouts.
 */

/** Below this width the window is compact (phones): sheets dock to the bottom edge. */
export const WINDOW_COMPACT_MAX_WIDTH = 600;

/** From this width the window is expanded: a record's detail panel docks to the inline end. */
export const WINDOW_EXPANDED_MIN_WIDTH = 840;

/** Below this height the window is compact (a phone held sideways). */
export const WINDOW_COMPACT_MAX_HEIGHT = 480;
