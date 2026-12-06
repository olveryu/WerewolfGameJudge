/**
 * Disclosure — the one fold of the app: a native `<details>`/`<summary>` (Modern Web Guidance
 * `accordion`). The element brings the keyboard, the expanded state for assistive technology and
 * find-in-page over the folded text; nothing here re-implements them. Folds are independent unless
 * `header` folds share an exclusive group (the native `name`). Group a run of folds in an element
 * with an accessible name (`aria-label` or `aria-labelledby`) at the call site; a call site places
 * or frames a fold from a wrapper element of its own and never styles the fold's classes.
 *
 * The variant says where the fold sits, and with it how its label row reads:
 * - `ruled`: a run of folds in reading content (rules, strategy), drawn as a ruled list; the
 *   marker sits before the label and turns, a tone bar marks a side, a gist reads while closed.
 * - `panel`: a fold in a panel or a game stage; 展开/收起 follows the label, and `tail` keeps the
 *   last two lines of the folded text in the row while closed (the context a reader continues
 *   from).
 * - `header`: a card or a list section whose head the call site composes (a board's name and
 *   counts, a proposal's summary); the marker sits before the head and turns. `name` makes the
 *   folds sharing it an exclusive accordion: opening one closes the others.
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
      /** Short name of what is folded (「好人」「更多」). */
      readonly label: string;
      /** The point of the folded part, read without opening it; null when the label is enough. */
      readonly gist: string | null;
      readonly tone: DisclosureTone;
    }
  | {
      readonly variant: 'panel';
      /** Short name of what is folded (「上一段」「各身份胜率 · 7 种」). */
      readonly label: string;
      readonly defaultOpen: boolean;
      /** The folded text whose last two lines stay in the row while closed; null for none. */
      readonly tail: string | null;
    }
  | {
      readonly variant: 'header';
      /** The head the reader presses, given the open state: text and badges, no other control. */
      readonly header: (isOpen: boolean) => ReactNode;
      readonly defaultOpen: boolean;
      /** Exclusive group of one list's folds, unique on the page; null for an independent fold. */
      readonly name: string | null;
      /** Test id of the head; null for the shared `disclosureSummary`. */
      readonly testId: string | null;
    }
  | {
      readonly variant: 'plain';
      /** Short name of what is folded (「查看趋势数据」). */
      readonly label: string;
    };

export type DisclosureProps = DisclosureVariant & {
  /** What opens. */
  readonly children: ReactNode;
};

export function Disclosure(props: DisclosureProps) {
  const [isOpen, setIsOpen] = useState(
    (props.variant === 'panel' || props.variant === 'header') && props.defaultOpen,
  );
  const isHeader = props.variant === 'header';
  return (
    <details
      className="disclosure"
      data-variant={props.variant}
      data-tone={props.variant === 'ruled' ? props.tone : undefined}
      name={isHeader && props.name !== null ? props.name : undefined}
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary
        className="disclosure-summary"
        data-testid={isHeader && props.testId !== null ? props.testId : TESTIDS.disclosureSummary}
      >
        <DisclosureLabelRow {...props} isOpen={isOpen} />
      </summary>
      <div className="disclosure-body">{props.children}</div>
    </details>
  );
}

function DisclosureLabelRow(props: DisclosureProps & { readonly isOpen: boolean }) {
  switch (props.variant) {
    case 'ruled':
      return (
        <>
          <IconChevronDown className="disclosure-marker" aria-hidden />
          {props.tone !== 'neutral' && <span className="disclosure-accent" aria-hidden />}
          <span className="disclosure-label">{props.label}</span>
          {props.gist !== null && <span className="disclosure-gist">{props.gist}</span>}
        </>
      );
    case 'panel':
      return (
        <>
          <span className="disclosure-label">{props.label}</span>
          <span className="disclosure-state" aria-hidden>
            {props.isOpen ? '收起' : '展开'}
          </span>
          {!props.isOpen && props.tail !== null && (
            <span className="disclosure-tail" aria-hidden>
              {props.tail}
            </span>
          )}
        </>
      );
    case 'header':
      return (
        <>
          <IconChevronDown className="disclosure-marker" aria-hidden />
          <span className="disclosure-head">{props.header(props.isOpen)}</span>
        </>
      );
    case 'plain':
      return <span className="disclosure-label">{props.label}</span>;
  }
}
