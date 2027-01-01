import './TextField.css';

import { type InputHTMLAttributes, type Ref, useState } from 'react';

import { InkIcon } from '@/components/InkIcon';

type TextFieldType =
  'text' | 'email' | 'password' | 'search' | 'number' | 'date' | 'datetime-local';

interface TextFieldBaseProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'className' | 'style' | 'type' | 'size' | 'aria-invalid'
> {
  ref?: Ref<HTMLInputElement>;
  /** Marks the value as rejected: `aria-invalid` and the error border. */
  invalid?: boolean;
  /** Centers short values (page numbers). */
  align?: 'start' | 'center';
  /** Show the controlled text length inside the field, next to its native limit. */
  showCount?: boolean;
}

/** `reveal` exists on a password field only: the types refuse it on any other type. */
type TextFieldProps = TextFieldBaseProps &
  (
    | {
        type: 'password';
        /** A trailing key that shows and hides the password. */
        reveal?: boolean;
      }
    | {
        /** `search` draws the pill filter frame with its leading search icon. */
        type?: Exclude<TextFieldType, 'password'>;
        reveal?: never;
      }
  );

/**
 * The app's single-line text field: native `<input>` with the theme's field skin. Its look comes
 * only from `type`, `invalid` and `align`; it fills its container's width and callers place it.
 */
export function TextField({
  type = 'text',
  invalid = false,
  align = 'start',
  reveal = false,
  showCount = false,
  ...rest
}: TextFieldProps) {
  const [isRevealed, setIsRevealed] = useState(false);
  const hasReveal = type === 'password' && reveal === true;
  const input = (
    <input
      {...rest}
      type={hasReveal && isRevealed ? 'text' : type}
      className="text-field"
      data-align={align}
      data-reveal={hasReveal || undefined}
      aria-invalid={invalid || undefined}
    />
  );
  if (showCount) {
    if (type !== 'text' || typeof rest.value !== 'string' || rest.maxLength === undefined) {
      throw new Error('TextField: a counter requires controlled text and a maximum length');
    }
    return (
      <span className="text-field-counted">
        {input}
        <span aria-hidden="true">
          {rest.value.length}/{rest.maxLength}
        </span>
      </span>
    );
  }
  if (type === 'search') {
    return (
      <label className="text-field-search">
        <InkIcon name="search" />
        {input}
      </label>
    );
  }
  if (hasReveal) {
    return (
      <span className="text-field-reveal">
        {input}
        <button
          type="button"
          className="text-field-reveal-toggle"
          aria-label="显示密码"
          aria-pressed={isRevealed}
          onClick={() => setIsRevealed((current) => !current)}
        >
          {isRevealed ? <InkIcon name="eyeOff" /> : <InkIcon name="eye" />}
        </button>
      </span>
    );
  }
  return input;
}
