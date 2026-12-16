import './Pressable.css';

import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Link } from 'react-router';

import { type KeyPressProps, useKeyPressAttributes } from './keyGroup';

type PressableProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'className' | 'style' | 'onClick'
> &
  KeyPressProps<ButtonHTMLAttributes<HTMLButtonElement>['onClick']> & {
    ref?: Ref<HTMLButtonElement>;
    /** Where the content sits: `start` for names and headings, `end` for numbers. */
    align?: 'start' | 'end';
    /**
     * Who draws the pressed state. `opacity` (default): the press dims its content. `face`: the
     * page's face (its only child, a registered key class; docs/DESIGN.md「按键」) draws the press:
     * press.css applies it to the child, so the user sees one feedback, not two.
     */
    pressFeedback?: 'opacity' | 'face';
    /**
     * The focus ring. `outset` (default): the app's ring (global.css). `inset`: drawn inside the
     * press, for a target filling a frame that clips (a drawing). `inverse`: the light ring for a
     * target on a dark surface (the dice felt), where the primary ring misses the contrast.
     */
    focusRing?: 'outset' | 'inset' | 'inverse';
  } & PressableSize;

/** How much of its container it takes; `fill` already includes the full width. */
type PressableSize =
  | {
      /** Fills its container's width (a table cell, a stat tile). */
      fullWidth?: boolean;
      fill?: never;
    }
  | {
      fullWidth?: never;
      /**
       * Fills its container in both axes (a grid cell, or the remaining space of a flex column)
       * and stretches its face to the full height.
       */
      fill: boolean;
    };

/**
 * A native button with no look of its own: the content it wraps is what the user sees and presses
 * (a sortable column heading, a metric that opens its exact value, a table row's identity cell).
 * It keeps the button semantics, the focus ring and the press feedback (its own dimming, or the
 * face's press with `pressFeedback="face"`); anything that should look like a key is a `Button`.
 */
export function Pressable({
  fullWidth = false,
  fill = false,
  align = 'start',
  pressFeedback = 'opacity',
  focusRing = 'outset',
  submit,
  look,
  disabled,
  type = 'button',
  'aria-busy': ariaBusy,
  'aria-disabled': ariaDisabled,
  onClick,
  children,
  ...rest
}: PressableProps) {
  // A busy face (the page's own class) reads as unavailable through
  // `[aria-busy='true'][aria-disabled='true'] > .face`.
  const press = useKeyPressAttributes({
    submit,
    look,
    onClick,
    viaForm: type === 'submit',
    disabled,
    ariaBusy,
    ariaDisabled,
  });
  return (
    <button
      {...rest}
      type={type}
      className="pressable"
      data-full-width={fullWidth || undefined}
      data-fill={fill || undefined}
      data-align={align}
      data-press={pressFeedback}
      data-focus-ring={focusRing === 'outset' ? undefined : focusRing}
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
 * The link form of `Pressable`, for a target that goes to another page: a router `Link` with the
 * same look, focus ring and press feedback, so it keeps link semantics (open in a new tab, read
 * out as a link). Like `ButtonLink` beside `Button`.
 */
export function PressableLink({
  to,
  fullWidth = false,
  pressFeedback = 'opacity',
  focusRing = 'outset',
  children,
  ...rest
}: {
  readonly to: string;
  /** Fills its container's width. */
  readonly fullWidth?: boolean;
  readonly pressFeedback?: 'opacity' | 'face';
  readonly focusRing?: 'outset' | 'inset' | 'inverse';
  readonly 'aria-label'?: string;
  readonly 'data-testid'?: string;
  readonly children: ReactNode;
}) {
  return (
    <Link
      {...rest}
      to={to}
      className="pressable"
      data-full-width={fullWidth || undefined}
      data-align="start"
      data-press={pressFeedback}
      data-focus-ring={focusRing === 'outset' ? undefined : focusRing}
    >
      {children}
    </Link>
  );
}
