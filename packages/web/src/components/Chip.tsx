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
 * A pill-shaped filter, selection or small action key; styled only by its props. A set of filter
 * chips a phone row cannot hold is laid out by `ChipGrid`; a few chips that share one row at their
 * own widths (the board picker's categories) and action chips are laid out by their caller.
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

/**
 * A named group of filter chips in equal columns, so every value is in view at a phone width; a
 * set of values a phone row cannot hold is a grid, never a sideways-scrolling row. The caller's
 * `className` places the grid (its padding and margins), never its tracks or gap.
 */
export function ChipGrid({
  label,
  columns,
  className,
  children,
  'data-testid': testId,
}: {
  readonly label: string;
  readonly columns: 2 | 3;
  readonly className?: string;
  readonly children: ReactNode;
  readonly 'data-testid'?: string;
}) {
  return (
    <div
      className={className === undefined ? 'chip-grid' : `chip-grid ${className}`}
      role="group"
      aria-label={label}
      data-columns={columns}
      data-testid={testId}
    >
      {children}
    </div>
  );
}
