import './DrawingReactionCountList.css';

import { GameStatsReactionIcon } from '@/components/GameStatsPanel';

import {
  DRAWING_REACTION_LABELS,
  DRAWING_REACTION_TYPES,
  type DrawingReactionCounts,
} from '../model/drawingReactions';

/** Read-only reaction totals: one icon and count per type, zeros included, in display order. */
export function DrawingReactionCountList({ counts }: { readonly counts: DrawingReactionCounts }) {
  return (
    <span className="drawing-reaction-count-list">
      {DRAWING_REACTION_TYPES.map((type) => (
        <span
          key={type}
          className="drawing-reaction-count-list-item"
          data-kind={type}
          role="img"
          aria-label={`${DRAWING_REACTION_LABELS[type]} ${counts[type]}`}
        >
          <GameStatsReactionIcon kind={type} />
          <span aria-hidden="true">{counts[type]}</span>
        </span>
      ))}
    </span>
  );
}
