/** AI chat bubble geometry: bubble size, pulse overhang and the default and clamped positions. */

export const BUBBLE_HEIGHT = 56;
export const BUBBLE_WIDTH = 56;
export const BUBBLE_MARGIN = 16;
export const BUBBLE_PULSE_MAX_SCALE = 1.8;
export const BUBBLE_PULSE_OVERHANG = (BUBBLE_WIDTH * (BUBBLE_PULSE_MAX_SCALE - 1)) / 2;
export const BUBBLE_HORIZONTAL_MARGIN = Math.ceil(Math.max(BUBBLE_MARGIN, BUBBLE_PULSE_OVERHANG));
/** Keeps the bubble clear of the page header. */
const BUBBLE_TOP_INSET = BUBBLE_MARGIN + 50;

export interface BubblePosition {
  readonly x: number;
  readonly y: number;
}

export interface BubbleViewport {
  readonly width: number;
  readonly height: number;
}

/** The tallest bottom safe-area inset (a phone's home indicator) the default spot stays clear of. */
const HOME_INDICATOR_INSET = 34;

/** Default bubble position: the bottom right corner, a margin above the home indicator. */
export function getDefaultPosition(screenWidth: number, screenHeight: number): BubblePosition {
  return {
    x: screenWidth - BUBBLE_WIDTH - BUBBLE_HORIZONTAL_MARGIN,
    y: screenHeight - BUBBLE_HEIGHT - BUBBLE_MARGIN - HOME_INDICATOR_INSET,
  };
}

/**
 * Keeps the bubble (and its pulse ring) inside the viewport and above the room's action zone:
 * `bottomReach` is how far the zone reaches above the viewport bottom (0 while it is absent), so
 * the bubble never covers a key the player has to press.
 */
export function clampBubblePosition(
  position: BubblePosition,
  viewport: BubbleViewport,
  bottomReach: number,
): BubblePosition {
  return {
    x: Math.max(
      BUBBLE_HORIZONTAL_MARGIN,
      Math.min(viewport.width - BUBBLE_WIDTH - BUBBLE_HORIZONTAL_MARGIN, position.x),
    ),
    y: Math.max(
      BUBBLE_TOP_INSET,
      Math.min(viewport.height - bottomReach - BUBBLE_HEIGHT - BUBBLE_MARGIN, position.y),
    ),
  };
}
