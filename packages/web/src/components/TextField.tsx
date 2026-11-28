import './TextField.css';

import { type InputHTMLAttributes, type Ref, useState } from 'react';

import IconEyeOffOutline from '~icons/ion/eye-off-outline';
import IconEyeOutline from '~icons/ion/eye-outline';
import IconSearch from '~icons/ion/search';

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
  if (type === 'search') {
    return (
      <label className="text-field-search">
        <IconSearch aria-hidden />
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
          {isRevealed ? <IconEyeOffOutline aria-hidden /> : <IconEyeOutline aria-hidden />}
        </button>
      </span>
    );
  }
  return input;
}
