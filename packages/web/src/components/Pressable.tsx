import './Pressable.css';

import type { ButtonHTMLAttributes, Ref } from 'react';

interface PressableProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'className' | 'style'
> {
  ref?: Ref<HTMLButtonElement>;
  /** Fills its container's width (a table cell, a stat tile). */
  fullWidth?: boolean;
  /** Where the content sits: `start` for names and headings, `end` for numbers. */
  align?: 'start' | 'end';
}

/**
 * A native button with no look of its own: the content it wraps is what the user sees and presses
 * (a sortable column heading, a metric that opens its exact value, a table row's identity cell).
 * It keeps the button semantics, the focus ring and the press feedback; anything that should look
 * like a key is a `Button` instead.
 */
export function Pressable({
  fullWidth = false,
  align = 'start',
  type = 'button',
  children,
  ...rest
}: PressableProps) {
  return (
    <button
      {...rest}
      type={type}
      className="pressable"
      data-full-width={fullWidth || undefined}
      data-align={align}
    >
      {children}
    </button>
  );
}
