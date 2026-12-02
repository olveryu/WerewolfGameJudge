/**
 * Assistant bubble geometry: its size, its default spot, and the one bound it has.
 *
 * The bubble goes wherever the user drags it (user ruling 2026-12-02). Its only bound is the
 * screen's safe area: no other surface's position or height enters `clampToScreen`.
 */

/** The bubble's side: the anchor's size comes from it (`--assistant-bubble-size`). */
export const BUBBLE_SIZE = 56;
/** The default spot's distance from the safe area. */
export const BUBBLE_MARGIN = 16;

export interface BubblePosition {
  readonly x: number;
  readonly y: number;
}

/** The stable viewport (keyboard shrinking excluded) and its four safe-area insets, in px. */
export interface ScreenBounds {
  readonly width: number;
  readonly height: number;
  readonly safeTop: number;
  readonly safeRight: number;
  readonly safeBottom: number;
  readonly safeLeft: number;
}

/** The spot before the user ever drags: bottom right, a margin inside the safe area. */
export function getDefaultPosition(screen: ScreenBounds): BubblePosition {
  return {
    x: screen.width - screen.safeRight - BUBBLE_SIZE - BUBBLE_MARGIN,
    y: screen.height - screen.safeBottom - BUBBLE_SIZE - BUBBLE_MARGIN,
  };
}

/** The only bound: the whole bubble inside the safe area. Drag, save and render use it. */
export function clampToScreen(position: BubblePosition, screen: ScreenBounds): BubblePosition {
  return {
    x: Math.min(
      Math.max(position.x, screen.safeLeft),
      screen.width - screen.safeRight - BUBBLE_SIZE,
    ),
    y: Math.min(
      Math.max(position.y, screen.safeTop),
      screen.height - screen.safeBottom - BUBBLE_SIZE,
    ),
  };
}
