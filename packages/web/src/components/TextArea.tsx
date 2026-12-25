import './TextField.css';

import type { Ref, TextareaHTMLAttributes } from 'react';

interface TextAreaProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'className' | 'style' | 'aria-invalid'
> {
  ref?: Ref<HTMLTextAreaElement>;
  /** Marks the value as rejected: `aria-invalid` and the error border. */
  invalid?: boolean;
  /**
   * `rows`: as tall as `rows` lines, the user can drag it taller. `auto`: grows with its content
   * and never scrolls, so everything written stays in view (notes read back later).
   * `auto-capped`: grows with its content up to three lines, then scrolls (a chat composer).
   * `fill`: fills its container's height (a writing task).
   */
  height?: 'rows' | 'auto' | 'auto-capped' | 'fill';
  /**
   * `field`: the standard boxed field. `quiet`: an inline field inside a list row — a tinted
   * fill with only an underline, so the row's own labels stay the first thing read.
   * `note`: compact writing on an already ruled or tinted surface.
   */
  tone?: 'field' | 'quiet' | 'note';
}

/**
 * The app's multi-line text field: native `<textarea>` with the same skin as `TextField`. Its look
 * comes only from `invalid`, `height` and `tone`; callers place it.
 */
export function TextArea({
  invalid = false,
  height = 'rows',
  tone = 'field',
  ...rest
}: TextAreaProps) {
  return (
    <textarea
      {...rest}
      className="text-field"
      data-height={height}
      data-tone={tone}
      aria-invalid={invalid || undefined}
    />
  );
}
