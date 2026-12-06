import './DraftFieldset.css';

import type { ReactNode } from 'react';

/**
 * A draft's fields while the work that submits them may run (DESIGN.md 按键): a native
 * `<fieldset disabled>` freezes every field, chip and stepper inside at once, so the request
 * carries what the user sees. The submitting key sits outside it and keeps its focus. It lays out
 * as a column with its parent's gap, so wrapping fields does not move them.
 */
export function DraftFieldset({
  label,
  held,
  role,
  children,
}: {
  /** The group's accessible name (a fieldset without a name is announced as a bare group). */
  readonly label: string;
  /** The submitting work is in flight (`keys.held`, or the submit key's own pending). */
  readonly held: boolean;
  /** A draft that is one choice among options is the radio group itself (a fieldset may be one). */
  readonly role?: 'radiogroup';
  readonly children: ReactNode;
}) {
  return (
    <fieldset className="draft-fieldset" role={role} aria-label={label} disabled={held}>
      {children}
    </fieldset>
  );
}
