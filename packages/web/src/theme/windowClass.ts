/**
 * The player app's window classes, Material 3's window size classes: the only viewport
 * breakpoints, and the one module that reads the viewport's measures.
 *
 * Script reads the window only through the functions below (ESLint `no-restricted-globals`,
 * `no-restricted-properties` and `no-restricted-syntax`, eslint.config.mjs VIEWPORT_READ) and
 * compares a width with a window class or a named content threshold. A stylesheet's viewport
 * `width`/`height` media features take only the values Stylelint
 * `media-feature-name-value-allowed-list` allows (stylelint.config.mjs WINDOW_MEDIA_VALUES), read
 * from this module.
 *
 * A room has two arrangements (`useWindowArrangement`): one column, which scrolls when the window
 * is short, and a split one for a landscape window at least compact-width wide, where height is the
 * scarce side: the seats or the canvas take the window's whole height and the status and actions
 * stand beside them. Everything else adapts inside one arrangement, sizing media to its container.
 */

import { useSyncExternalStore } from 'react';

/** Below this width the window is compact (phones): sheets dock to the bottom edge. */
export const WINDOW_COMPACT_MAX_WIDTH = 600;

/** From this width the window is expanded: a record's detail panel docks to the inline end. */
export const WINDOW_EXPANDED_MIN_WIDTH = 840;

/**
 * @public Below this height the window is compact (a phone held sideways). Only stylesheets use
 * it, through stylelint.config.mjs, which reads this module with jiti.
 */
export const WINDOW_COMPACT_MAX_HEIGHT = 480;

/**
 * The split arrangement's window: at least compact-width wide and wider than tall (`orientation`
 * is landscape only when the width exceeds the height). A tall wide window (an unfolded foldable
 * held upright) keeps the one column, whose seats and actions already fit its height.
 */
const SPLIT_ARRANGEMENT_QUERY = `(min-width: ${WINDOW_COMPACT_MAX_WIDTH}px) and (orientation: landscape)`;

/** How a room lays its content out in this window. */
export type WindowArrangement = 'column' | 'split';

function getSplitArrangementQuery(): MediaQueryList {
  return window.matchMedia(SPLIT_ARRANGEMENT_QUERY);
}

function subscribeArrangement(listener: () => void): () => void {
  const query = getSplitArrangementQuery();
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/** The room arrangement for this window, updated when the window crosses the split query. */
export function useWindowArrangement(): WindowArrangement {
  return useSyncExternalStore(subscribeArrangement, () =>
    getSplitArrangementQuery().matches ? 'split' : 'column',
  );
}

function subscribeResize(listener: () => void): () => void {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
}

/** The layout viewport width in CSS pixels, without a scrollbar, updated on resize. */
export function useViewportWidth(): number {
  return useSyncExternalStore(subscribeResize, () => document.documentElement.clientWidth);
}

/**
 * The window's inner size now (`innerWidth`/`innerHeight`, a scrollbar included): for placing
 * something on screen, not for picking a layout.
 */
export function readWindowSize(): { readonly width: number; readonly height: number } {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** The visual viewport, the part of the page in view, which a soft keyboard shrinks. */
export function getVisualViewport(): VisualViewport {
  const viewport = window.visualViewport;
  // Every supported shell (WeChat web-view included) has it; the test setup provides one.
  if (viewport === null) throw new Error('[FAIL-FAST] window.visualViewport is unavailable');
  return viewport;
}
