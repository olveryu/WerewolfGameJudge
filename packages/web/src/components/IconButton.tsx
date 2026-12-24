import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

import { type KeyPressProps, useKeyPressAttributes } from './keyGroup';

type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'className' | 'style' | 'onClick'
> &
  KeyPressProps<ButtonHTMLAttributes<HTMLButtonElement>['onClick']> & {
    /** Accessible name; the icon itself is decorative. */
    label: string;
    icon: ReactNode;
    /** Draw a square ink key around the icon, as on a numeric stepper. */
    framed?: boolean;
    /** `sm` and `md` share the touch target; they differ in the icon size, `lg` a larger icon. */
    size?: 'sm' | 'md' | 'lg';
    /**
     * `surface`: the square ink-framed key. `plain`: no border, fill or shadow, the icon in the
     * surrounding text color. `on-media`: over photos and drawings (overlay fill, inverse icon).
     * `primary`: the filled primary key (Button's `primary` fill) for an icon-only main action
     * such as a composer's send; at most one per view, like any primary key.
     */
    variant?: 'surface' | 'plain' | 'on-media' | 'primary';
    /** Marks a header action whose mode is on (a filter applied, music playing). */
    active?: boolean;
    /** The button element (a panel subpage focuses its back key on open). */
    ref?: Ref<HTMLButtonElement>;
  };

/** A square icon-only button sized to the minimum touch target; styled only by its props. */
export function IconButton({
  label,
  icon,
  framed,
  size = 'md',
  variant = 'surface',
  active = false,
  submit,
  look,
  disabled,
  type = 'button',
  'aria-busy': ariaBusy,
  'aria-disabled': ariaDisabled,
  onClick,
  ...rest
}: IconButtonProps) {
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
      className="icon-button"
      data-press
      data-size={size}
      data-variant={variant}
      data-ink-frame={framed || undefined}
      data-active={active || undefined}
      aria-label={label}
      disabled={press.disabled}
      aria-busy={press.ariaBusy}
      aria-disabled={press.ariaDisabled}
      onClick={press.onClick}
    >
      {icon}
    </button>
  );
}
