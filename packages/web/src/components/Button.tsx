import './Button.css';

import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Link } from 'react-router';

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

/** Paints a filled button in a faction's color (role cards, encyclopedia detail). */
export type ButtonTone = 'wolf' | 'god' | 'villager' | 'third' | 'neutral';

export interface ButtonBaseProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'className' | 'style' | 'aria-pressed'
> {
  ref?: Ref<HTMLButtonElement>;
  /** `xs`: the compact key of dense item grids (caption-small text on the `sm` height). */
  size?: 'xs' | 'sm' | 'md' | 'lg';
  tone?: ButtonTone;
  /** Fills the width of its container. */
  fullWidth?: boolean;
  /** Shows the busy state and blocks presses. */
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
 * `variant`, `size`, `tone` and `fullWidth`: callers place it, the button styles itself. Inside a
 * `--density: compact` region (tokens.css) it answers with shorter keys and quieter weights.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  tone,
  fullWidth = false,
  loading = false,
  pressed,
  disabled,
  type = 'button',
  'aria-busy': ariaBusy,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className="button"
      data-variant={variant}
      data-size={size}
      data-tone={tone}
      data-full-width={fullWidth || undefined}
      aria-pressed={pressed}
      disabled={disabled === true || loading}
      // A caller marks a key busy without disabling it (it keeps focus); `loading` also disables.
      aria-busy={loading || ariaBusy}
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
