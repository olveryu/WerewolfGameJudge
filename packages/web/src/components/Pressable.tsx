import './Pressable.css';

import type { ButtonHTMLAttributes, Ref } from 'react';

import { busyKeyAttributes } from './keyPress';

interface PressableProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'className' | 'style'
> {
  ref?: Ref<HTMLButtonElement>;
  /** Fills its container's width (a table cell, a stat tile). */
  fullWidth?: boolean;
  /** Where the content sits: `start` for names and headings, `end` for numbers. */
  align?: 'start' | 'end';
  /**
   * Who draws the pressed state. `opacity` (default): the press dims its content. `face`: the
   * page's face draws its own press through `:active > .face` (docs/DESIGN.md「按键」), so the
   * press adds nothing on top and the user sees one feedback, not two.
   */
  pressFeedback?: 'opacity' | 'face';
  /**
   * The focus ring. `outset` (default): the app's ring (global.css). `inset`: drawn inside the
   * press, for a target filling a frame that clips (a drawing). `inverse`: the light ring for a
   * target on a dark surface (the dice felt), where the primary ring misses the contrast.
   */
  focusRing?: 'outset' | 'inset' | 'inverse';
  /**
   * The target's own work is in flight: busy, focusable, presses swallowed (keyPress.ts); the
   * face reads it as unavailable through `[aria-busy='true'][aria-disabled='true'] > .face`.
   */
  loading?: boolean;
}

/**
 * A native button with no look of its own: the content it wraps is what the user sees and presses
 * (a sortable column heading, a metric that opens its exact value, a table row's identity cell).
 * It keeps the button semantics, the focus ring and the press feedback (its own dimming, or the
 * face's press with `pressFeedback="face"`); anything that should look like a key is a `Button`.
 */
export function Pressable({
  fullWidth = false,
  align = 'start',
  pressFeedback = 'opacity',
  focusRing = 'outset',
  loading = false,
  type = 'button',
  'aria-busy': ariaBusy,
  'aria-disabled': ariaDisabled,
  onClick,
  children,
  ...rest
}: PressableProps) {
  const busy = busyKeyAttributes({ loading, onClick, ariaBusy, ariaDisabled });
  return (
    <button
      {...rest}
      type={type}
      className="pressable"
      data-full-width={fullWidth || undefined}
      data-align={align}
      data-press-feedback={pressFeedback}
      data-focus-ring={focusRing === 'outset' ? undefined : focusRing}
      aria-busy={busy.ariaBusy}
      aria-disabled={busy.ariaDisabled}
      onClick={busy.onClick}
    >
      {children}
    </button>
  );
}
