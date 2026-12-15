import './DrawingReactionPicker.css';

import type { ReactNode } from 'react';

import { DrawingReactionChips, type DrawingReactionChoice } from './DrawingReactionChips';

/**
 * The reaction chips with an optional entry sharing their row: with an entry the chips sit at its
 * trailing end as compact chips; without one they fill their own row as regular chips. The game
 * owns availability, submission, and the recipient.
 */
export function DrawingReactionPicker({
  choices,
  entry,
}: {
  readonly choices: readonly DrawingReactionChoice[];
  readonly entry: ReactNode | null;
}) {
  if (entry === null) {
    return <DrawingReactionChips choices={choices} size="regular" />;
  }
  return (
    <div className="drawing-reaction-row">
      <div className="drawing-reaction-entry">{entry}</div>
      <DrawingReactionChips choices={choices} size="compact" />
    </div>
  );
}
