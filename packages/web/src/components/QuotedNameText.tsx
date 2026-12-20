import './QuotedNameText.css';

import { Fragment } from 'react';

/** A 「quoted」 name in prose: a key's label, a role, a stage. */
const QUOTED_NAME = /(「[^」]*」)/;

/**
 * Prose whose 「quoted」 names never break across lines: a line wraps before 「不用技能」, never
 * between 「不 and 用技能」. Chinese breaks between any two characters, so the name is kept whole
 * by its own non-wrapping span; the prose around it wraps as usual.
 */
// Keys are the parts' positions: the split of one string, never reordered.
export function QuotedNameText({ text }: { readonly text: string }) {
  return text.split(QUOTED_NAME).map((part, index) =>
    QUOTED_NAME.test(part) ? (
      <span className="quoted-name" key={index}>
        {part}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}
