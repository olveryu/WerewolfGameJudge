import './Chip.css';

import type { ReactNode } from 'react';

import { type KeyPressProps, useKeyPressAttributes } from './keyGroup';

/** A chip's fill: a faction's colour (board filters, the notepad's role guesses), or success. */
export type ChipTone = 'wolf' | 'god' | 'villager' | 'third' | 'neutral' | 'success';

type ChipProps = KeyPressProps<() => void> & {
  readonly children: ReactNode;
  /**
   * A filter or selection chip when set (announced as a toggle, filled when on); a plain action
   * chip when omitted.
   */
  readonly pressed?: boolean;
  /** Accent for the text and the filled state: a faction, or `success` for a done state; primary when omitted. */
  readonly tone?: ChipTone;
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
