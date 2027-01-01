import './WholeTermsText.css';

import { Fragment } from 'react';

/**
 * A term to keep together: a 「quoted」 name (a key's label, a role, a stage) or a
 * seat number (`formatSeat`'s 「N号」, also written 「N 号」 in prose) with its
 * optional display label. Keep the separator attached to both sides.
 */
const WHOLE_TERM = /(「[^」]*」|\d+ ?号(?: · [^\s，。！？、]+)?)/;

/**
 * Prefer wrapping before 「不用技能」 or 「11号」. A term longer than the whole line can still wrap.
 */
// Keys are the parts' positions: the split of one string, never reordered.
export function WholeTermsText({ text }: { readonly text: string }) {
  return text.split(WHOLE_TERM).map((part, index) =>
    WHOLE_TERM.test(part) ? (
      <span className="whole-term" data-quoted={part.startsWith('「') || undefined} key={index}>
        {part}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}
