import './Chip.css';

import type { ReactNode } from 'react';

import { type KeyPressProps, useKeyPressAttributes } from './keyGroup';

/** A chip's fill: a faction's colour (board filters, the notepad's role guesses), or success. */
export type ChipTone = 'wolf' | 'god' | 'villager' | 'third' | 'neutral' | 'success';

/**
 * A chip's own hue where the resting chip stays neutral: it colours the leading icon at rest and
 * the whole chip once pressed (tint, ink, edge). `tone` colours the resting chip's text and edge too.
 * A hue chip is one of a one-time choice: disabled, the pressed chip keeps full strength and every
 * other chip lies flat (after a choice, or where the viewer cannot choose at all).
 */
export type ChipHue = 'success' | 'warning' | 'error';

type ChipProps = KeyPressProps<() => void> & {
  readonly children: ReactNode;
  /**
   * A filter or selection chip when set (announced as a toggle, filled when on); a plain action
   * chip when omitted.
   */
  readonly pressed?: boolean;
  /** Accent for the text and the filled state: a faction, or `success` for a done state; primary when omitted. */
  readonly tone?: ChipTone;
  /** The icon's hue at rest and the pressed chip's colour, the resting chip neutral; see `ChipHue`. */
  readonly hue?: ChipHue;
  /** Let the artwork identify the key, with a brush circle for the confirmed choice. */
  readonly illustrated?: boolean;
  readonly disabled?: boolean;
  /**
   * `sm`: the 32px chip for a chip that shares a row with other content; its touch target stays
   * 44px on a coarse pointer (`Chip.css`). The full touch-target height when omitted.
   */
  readonly size?: 'sm';
  /** Accessible name when the visible label alone is not enough. */
  readonly 'aria-label'?: string;
  readonly 'data-testid'?: string;
};

/**
 * A pill-shaped filter, selection or small action key; styled only by its props and laid out by
 * its caller. Chips are a few values that share one row (the board picker's categories) or action
 * keys; a filter with more values than a phone row holds is a drop-down (docs/DESIGN.md
 * "Choosing among values").
 */
export function Chip({
  children,
  onClick,
  submit,
  look,
  pressed,
  tone,
  hue,
  illustrated,
  disabled,
  size,
  'aria-label': ariaLabel,
  'data-testid': testId,
}: ChipProps) {
  const press = useKeyPressAttributes({
    submit,
    look,
    onClick,
    viaForm: false,
    disabled,
    ariaBusy: undefined,
    ariaDisabled: undefined,
  });
  return (
    <button
      type="button"
      className="chip"
      data-press
      aria-pressed={pressed}
      aria-label={ariaLabel}
      data-tone={tone}
      data-hue={hue}
      data-illustrated={illustrated}
      data-size={size}
      data-testid={testId}
      disabled={press.disabled}
      aria-busy={press.ariaBusy}
      aria-disabled={press.ariaDisabled}
      onClick={press.onClick}
    >
      {children}
    </button>
  );
}
