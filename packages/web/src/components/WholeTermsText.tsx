import './WholeTermsText.css';

import { Fragment } from 'react';

/**
 * A term prose must never break inside: a 「quoted」 name (a key's label, a role, a stage) or a
 * seat number (`formatSeat`'s 「N号」, also written 「N 号」 in prose).
 */
const WHOLE_TERM = /(「[^」]*」|\d+ ?号)/;

/**
 * Prose whose terms never break across lines: a line wraps before 「不用技能」 or 「11号」, never
 * between 「不 and 用技能」 or 「11 and 号」. Chinese breaks between any two characters, so each term
 * is kept whole by its own non-wrapping span; the prose around it wraps as usual.
 */
// Keys are the parts' positions: the split of one string, never reordered.
export function WholeTermsText({ text }: { readonly text: string }) {
  return text.split(WHOLE_TERM).map((part, index) =>
    WHOLE_TERM.test(part) ? (
      <span className="whole-term" key={index}>
        {part}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}
