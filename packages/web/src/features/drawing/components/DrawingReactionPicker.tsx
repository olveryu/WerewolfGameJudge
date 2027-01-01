import './DrawingReactionPicker.css';

import type { ReactNode } from 'react';

import type { DrawingReactionCounts } from '../model/drawingReactions';
import { DrawingReactionChips, type DrawingReactionChoice } from './DrawingReactionChips';
import { DrawingReactionCountList } from './DrawingReactionCountList';

/** The log is independent of sending permission. Only a reveal supplies counts. */
export function DrawingReactionPicker({
  choices,
  entry,
  counts,
}: {
  readonly choices: readonly DrawingReactionChoice[] | null;
  readonly entry: ReactNode | null;
  readonly counts: DrawingReactionCounts | null;
}) {
  const gifts = choices ? (
    <DrawingReactionChips choices={choices} size="regular" counts={counts} />
  ) : counts ? (
    <DrawingReactionCountList counts={counts} look="labeled" />
  ) : null;
  if (entry === null) return gifts;
  return (
    <div className="drawing-reaction-row">
      {gifts}
      <div className="drawing-reaction-entry">{entry}</div>
    </div>
  );
}
