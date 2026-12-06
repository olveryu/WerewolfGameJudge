/**
 * Disclosure — the one fold of the app: a native `<details>`/`<summary>` (Modern Web Guidance
 * `accordion`). The element brings the keyboard, the expanded state for assistive technology and
 * find-in-page over the folded text; nothing here re-implements them. Folds are independent (no
 * exclusive `name`): a reader may keep several open. Group a run of folds in an element with an
 * accessible name (`aria-label` or `aria-labelledby`) at the call site; a call site places or
 * frames a fold from a wrapper element of its own and never styles the fold's classes.
 *
 * The variant says where the fold sits, and with it how its label row reads:
 * - `ruled`: a run of folds in reading content (rules, strategy), drawn as a ruled list; the
 *   marker sits before the label and turns, a tone bar marks a side, a gist reads while closed.
 * - `row`: a fold in a panel's list (a stats panel); a quiet row that ends in ＋/－.
 * - `toggle`: a framed area of a game stage; the row ends in 展开/收起, and `tail` keeps the last
 *   two lines of the folded text in the row while closed (the context a reader continues from).
 * - `plain`: a dense workspace or a form section (admin, a config editor); the platform marker.
 */
import './Disclosure.css';

import { type ReactNode, useState } from 'react';

import { TESTIDS } from '@/testids';
import IconChevronDown from '~icons/ion/chevron-down';

/** Accent of a ruled label and its colour bar: a side of the table, a warning, or plain text (no bar). */
export type DisclosureTone = 'neutral' | 'good' | 'evil' | 'third' | 'warning';

type DisclosureVariant =
  | {
      readonly variant: 'ruled';
      /** The point of the folded part, read without opening it; null when the label is enough. */
      readonly gist: string | null;
      readonly tone: DisclosureTone;
    }
  | { readonly variant: 'row' }
  | {
      readonly variant: 'toggle';
      readonly defaultOpen: boolean;
      /** The folded text whose last two lines stay in the row while closed; null for none. */
      readonly tail: string | null;
    }
  | { readonly variant: 'plain' };

export type DisclosureProps = DisclosureVariant & {
  /** Short name of what is folded (「好人」「上一段」「查看趋势数据」). */
  readonly label: string;
  /** What opens. */
  readonly children: ReactNode;
};

export function Disclosure(props: DisclosureProps) {
  const [isOpen, setIsOpen] = useState(props.variant === 'toggle' && props.defaultOpen);
  return (
    <details
      className="disclosure"
      data-variant={props.variant}
      data-tone={props.variant === 'ruled' ? props.tone : undefined}
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary className="disclosure-summary" data-testid={TESTIDS.disclosureSummary}>
        {props.variant === 'ruled' && (
          <>
            <IconChevronDown className="disclosure-marker" aria-hidden />
            {props.tone !== 'neutral' && <span className="disclosure-accent" aria-hidden />}
          </>
        )}
        <span className="disclosure-label">{props.label}</span>
        {props.variant === 'ruled' && props.gist !== null && (
          <span className="disclosure-gist">{props.gist}</span>
        )}
        {props.variant === 'row' && (
          <span className="disclosure-end" aria-hidden>
            {isOpen ? '−' : '+'}
          </span>
        )}
        {props.variant === 'toggle' && (
          <span className="disclosure-end" aria-hidden>
            {isOpen ? '收起' : '展开'}
          </span>
        )}
        {props.variant === 'toggle' && !isOpen && props.tail !== null && (
          <span className="disclosure-tail" aria-hidden>
            {props.tail}
          </span>
        )}
      </summary>
      <div className="disclosure-body">{props.children}</div>
    </details>
  );
}
