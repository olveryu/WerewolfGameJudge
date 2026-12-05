import './Button.css';

import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { busyKeyAttributes } from './keyPress';

interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'className' | 'style'
> {
  /** Accessible name; the icon itself is decorative. */
  label: string;
  icon: ReactNode;
  /** `sm` and `md` share the touch target; they differ in the icon size, `lg` a larger icon. */
  size?: 'sm' | 'md' | 'lg';
  /**
   * `surface`: the raised round key. `plain`: no border, fill or shadow, the icon in the
   * surrounding text color. `on-media`: over photos and drawings (overlay fill, inverse icon).
   * `primary`: the filled primary key (Button's `primary` fill) for an icon-only main action
   * such as a composer's send; at most one per view, like any primary key.
   */
  variant?: 'surface' | 'plain' | 'on-media' | 'primary';
  /** Marks a header action whose mode is on (a filter applied, music playing). */
  active?: boolean;
  /** The key's own work is in flight: busy, focusable, presses swallowed (keyPress.ts). */
  loading?: boolean;
}

/** A square icon-only button sized to the minimum touch target; styled only by its props. */
export function IconButton({
  label,
  icon,
  size = 'md',
  variant = 'surface',
  active = false,
  loading = false,
  type = 'button',
  'aria-busy': ariaBusy,
  'aria-disabled': ariaDisabled,
  onClick,
  ...rest
}: IconButtonProps) {
  const busy = busyKeyAttributes({ loading, onClick, ariaBusy, ariaDisabled });
  return (
    <button
      {...rest}
      type={type}
      className="icon-button"
      data-size={size}
      data-variant={variant}
      data-active={active || undefined}
      aria-label={label}
      aria-busy={busy.ariaBusy}
      aria-disabled={busy.ariaDisabled}
      onClick={busy.onClick}
    >
      {icon}
    </button>
  );
}
