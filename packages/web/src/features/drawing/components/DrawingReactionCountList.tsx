import './DrawingReactionCountList.css';

import { GameStatsReactionIcon } from '@/components/GameStatsPanel';

import {
  DRAWING_REACTION_LABELS,
  DRAWING_REACTION_TYPES,
  type DrawingReactionCounts,
} from '../model/drawingReactions';

/**
 * How a count reads: `icon` — the icon and the count, named only to assistive technology (a
 * ranking cell's detail); `labeled` — the icon, the reaction's name and the count, all visible (a
 * standalone summary line).
 */
export type DrawingReactionCountLook = 'icon' | 'labeled';

/** Read-only reaction totals: one entry per type, zeros included, in display order. */
export function DrawingReactionCountList({
  counts,
  look,
}: {
  readonly counts: DrawingReactionCounts;
  readonly look: DrawingReactionCountLook;
}) {
  return (
    <span className="drawing-reaction-count-list" data-look={look}>
      {DRAWING_REACTION_TYPES.map((type) =>
        look === 'icon' ? (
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
        ) : (
          <span key={type} className="drawing-reaction-count-list-item" data-kind={type}>
            <GameStatsReactionIcon kind={type} />
            {DRAWING_REACTION_LABELS[type]}
            <b className="drawing-reaction-count-list-count">{counts[type]}</b>
          </span>
        ),
      )}
    </span>
  );
}
