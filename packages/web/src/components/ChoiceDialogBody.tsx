/**
 * The body of a dialog answered with `ChoiceCard`s (a vote, a quest card, a policy): what the
 * choice is about, then the cards. In a short window (compact height, theme/windowClass.ts) the
 * two stand side by side, so the cards, the dialog's answer, stay in view whole instead of
 * scrolling under its pinned keys; otherwise both flow in the dialog's own column, unchanged.
 */
import './ChoiceDialogBody.css';

import type { ReactNode } from 'react';

export function ChoiceDialogBody({
  context,
  answer,
}: {
  /** What the choice is about: the team, the countdown, who has not answered. */
  readonly context: ReactNode;
  /** The `choice-row` of cards and any line about them. */
  readonly answer: ReactNode;
}) {
  return (
    <div className="choice-dialog-body">
      <div className="choice-dialog-context">{context}</div>
      <div className="choice-dialog-answer">{answer}</div>
    </div>
  );
}
