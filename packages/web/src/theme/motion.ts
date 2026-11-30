/**
 * Motion durations that a script times as well as a stylesheet: the one source for each, published
 * as a CSS custom property on the document root by `applyMotionTokens` (the speed tiers and the
 * other choreography live in tokens.css). A stylesheet reads the property; the script reads the
 * constant, so the two can never drift apart.
 */

/** The dice cup's shake; the cup settles when this timer ends. */
export const DICE_CUP_SHAKE_MS = 1400;

/** The werewolf home spotlight's card flip; the face swaps at its midpoint. */
export const HOME_SPOTLIGHT_FLIP_MS = 600;

/** Publishes the script-timed durations above as custom properties on the root. */
export function applyMotionTokens(root: HTMLElement): void {
  root.style.setProperty('--duration-dice-cup-shake', `${DICE_CUP_SHAKE_MS}ms`);
  root.style.setProperty('--duration-home-spotlight-flip', `${HOME_SPOTLIGHT_FLIP_MS}ms`);
}
