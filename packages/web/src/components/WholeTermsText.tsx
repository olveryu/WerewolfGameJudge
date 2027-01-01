import './WholeTermsText.css';

import { Fragment } from 'react';

/**
 * A term to keep together: a 「quoted」 name (a key's label, a role, a stage) or a
 * seat number (`formatSeat`'s 「N号」, also written 「N 号」 in prose).
 */
const WHOLE_TERM = /(「[^」]*」|\d+ ?号)/;

/**
 * Prefer wrapping before 「不用技能」 or 「11号」. A term longer than the whole line can still wrap.
 */
// Keys are the parts' positions: the split of one string, never reordered.
export function WholeTermsText({ text }: { readonly text: string | readonly string[] }) {
  const parts = typeof text === 'string' ? text.split(WHOLE_TERM) : text;
  return parts.map((part, index) =>
    (typeof text === 'string' ? WHOLE_TERM.test(part) : part.trim().length > 0) ? (
      <span
        className="whole-term"
        data-quoted={(typeof text === 'string' && part.startsWith('「')) || undefined}
        key={index}
      >
        {part}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}
