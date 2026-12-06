import './DraftFieldset.css';

import type { ReactNode } from 'react';

import { useKeyGroupContext } from '@/components/keyGroup';

/**
 * A draft's fields while the work that submits them may run (DESIGN.md 按键): a native
 * `<fieldset disabled>` freezes every field, chip and stepper inside at once while the enclosing
 * key group's work is in flight, so the request carries what the user sees. The submitting key
 * sits outside it and keeps its focus. It lays out as a column with its parent's gap, so wrapping
 * fields does not move them.
 */
export function DraftFieldset({
  label,
  role,
  submittedBy,
  children,
}: {
  /** The group's accessible name (a fieldset without a name is announced as a bare group). */
  readonly label: string;
  /** A draft that is one choice among options is the radio group itself (a fieldset may be one). */
  readonly role?: 'radiogroup';
  /**
   * The group's keys that submit this draft, when only some do: the fields freeze while one of
   * them runs, and stay live while the group's other work runs (a key inside the draft keeps its
   * focus while its own work runs). Omitted: every key of the group submits it.
   */
  readonly submittedBy?: readonly string[];
  readonly children: ReactNode;
}) {
  const { flight } = useKeyGroupContext('DraftFieldset');
  const frozen =
    submittedBy === undefined
      ? flight.inFlight
      : flight.pendingKey !== null && submittedBy.includes(flight.pendingKey);
  return (
    <fieldset className="draft-fieldset" role={role} aria-label={label} disabled={frozen}>
      {children}
    </fieldset>
  );
}
