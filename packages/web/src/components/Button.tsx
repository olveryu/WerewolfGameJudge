import './Button.css';

import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Link } from 'react-router';

import { busyKeyAttributes } from './keyPress';

/**
 * `danger-outline`: the entry to a destructive step that a decision card then confirms (reject,
 * revoke): red ink and edge, no fill, so it never outweighs the primary key. `text`: a link-like
 * key with no box (open a record, retry, go back). `stage-secondary`: the secondary key on a dark
 * full-screen stage (the card-pack opening), a translucent veil that stays below the primary key.
 */
type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'stage-secondary'
  | 'danger'
  | 'danger-outline'
  | 'ghost'
  | 'outline'
  | 'soft'
  | 'text';

export interface ButtonBaseProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'className' | 'style' | 'aria-pressed'
> {
  ref?: Ref<HTMLButtonElement>;
  /** `xs`: the compact key of dense item grids (caption-small text on the `sm` height). */
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Fills the width of its container. */
  fullWidth?: boolean;
  /**
   * One of a row of equal-width cells: the inline padding narrows so the label keeps the cell's
   * width. `dense` is for the narrowest cells: caption text on one line, the tightest padding.
   */
  cell?: 'regular' | 'dense';
  /**
   * The key's command is in flight: it reads as busy and unavailable (the disabled look) and
   * swallows presses, but stays focusable, so focus and the screen-reader position survive the
   * wait. A key that stays pressable while something else is busy (the room menu) passes
   * `aria-busy` alone instead.
   */
  loading?: boolean;
}

/**
 * A toggle key (upvote) is a `secondary` key that carries `pressed` as `aria-pressed`; only that
 * variant has a pressed look (Button.css), so the type admits `pressed` on it alone.
 */
type ButtonProps = ButtonBaseProps &
  (
    | { variant?: Exclude<ButtonVariant, 'secondary'>; pressed?: never }
    | { variant: 'secondary'; pressed?: boolean }
  );

/**
 * The app's text button; native `<button>` with token-based variants. Its look comes only from
 * `variant`, `size`, `fullWidth` and `cell`: callers place it, the button styles itself. Inside a
 * `--density: compact` region (tokens.css) it answers with shorter keys and quieter weights.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  cell,
  loading = false,
  pressed,
  disabled,
  type = 'button',
  'aria-busy': ariaBusy,
  'aria-disabled': ariaDisabled,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const busy = busyKeyAttributes({ loading, onClick, ariaBusy, ariaDisabled });
  return (
    <button
      {...rest}
      type={type}
      className="button"
      data-variant={variant}
      data-size={size}
      data-full-width={fullWidth || undefined}
      data-cell={cell}
      aria-pressed={pressed}
      disabled={disabled}
      // Busy, not disabled: a native `disabled` would drop focus mid-command (keyPress.ts).
      aria-busy={busy.ariaBusy}
      aria-disabled={busy.ariaDisabled}
      onClick={busy.onClick}
    >
      {children}
    </button>
  );
}

/**
 * A link drawn as a `Button` (the same sheet, variants and sizes): navigation that sits among
 * keys or in running text (`variant="text"`, the default). `replace` swaps the history entry
 * (a section switch inside one workspace, not a new page).
 */
export function ButtonLink({
  to,
  replace = false,
  variant = 'text',
  size = 'md',
  children,
}: {
  readonly to: string;
  readonly replace?: boolean;
  readonly variant?: Exclude<ButtonVariant, 'danger' | 'danger-outline'>;
  readonly size?: 'sm' | 'md';
  readonly children: ReactNode;
}) {
  return (
    <Link to={to} replace={replace} className="button" data-variant={variant} data-size={size}>
      {children}
    </Link>
  );
}
