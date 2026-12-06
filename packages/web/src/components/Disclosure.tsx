/**
 * Disclosure — the shared fold: a native `<details>`/`<summary>` (Modern Web Guidance
 * `accordion`). The element brings the keyboard, the expanded state for assistive technology and
 * find-in-page over the folded text; nothing here re-implements them. The marker sits before the
 * label and turns; the body slides only when motion is allowed. Folds are independent (no
 * exclusive `name`): a reader may keep several open. Group a run of folds in an element with an
 * accessible name (`aria-label` or `aria-labelledby`) at the call site.
 */
import './Disclosure.css';

import type { ReactNode } from 'react';

import IconChevronDown from '~icons/ion/chevron-down';

/** Accent of the label and its colour bar: a side of the table, a warning, or plain text (no bar). */
export type DisclosureTone = 'neutral' | 'good' | 'evil' | 'third' | 'warning';

export function Disclosure({
  label,
  gist,
  tone,
  children,
}: {
  /** Short name of what is folded (「好人」「易错点」). */
  readonly label: string;
  /** The point of the folded part, read without opening it; null when the label is enough. */
  readonly gist: string | null;
  readonly tone: DisclosureTone;
  /** What opens. */
  readonly children: ReactNode;
}) {
  return (
    <details className="disclosure" data-tone={tone}>
      <summary className="disclosure-summary">
        <IconChevronDown className="disclosure-marker" aria-hidden />
        {tone !== 'neutral' && <span className="disclosure-accent" aria-hidden />}
        <span className="disclosure-label">{label}</span>
        {gist !== null && <span className="disclosure-gist">{gist}</span>}
      </summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}
