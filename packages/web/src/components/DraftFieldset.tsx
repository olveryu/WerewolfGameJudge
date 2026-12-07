import './DraftFieldset.css';

import { type ReactNode, useId } from 'react';

import { useGroupHold } from '@/components/keyGroup';

/**
 * A draft's fields while the work that submits them may run (DESIGN.md 按键): a native
 * `<fieldset disabled>` freezes every field, chip, stepper and key inside at once while the
 * enclosing key group's work is in flight, so the request carries what the user sees. The
 * submitting key sits outside it and keeps its focus. A key that edits the draft from elsewhere on
 * the page (清空, 重置, a question's 取消) sits in a fieldset of its own with the same legend. It
 * lays out as a column with its parent's gap, so wrapping fields does not move them.
 */
export function DraftFieldset({
  legend,
  role,
  submittedBy,
  children,
}: {
  /** The group's name, its `<legend>` (kept for assistive technology only). */
  readonly legend: string;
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
  const frozen = useGroupHold('DraftFieldset', submittedBy ?? 'any');
  const legendId = useId();
  return (
    <fieldset
      className="draft-fieldset"
      role={role}
      // A fieldset is named by its legend natively; a fieldset given another role names it so too.
      aria-labelledby={role === undefined ? undefined : legendId}
      disabled={frozen}
    >
      <legend id={legendId} className="visually-hidden">
        {legend}
      </legend>
      {children}
    </fieldset>
  );
}
