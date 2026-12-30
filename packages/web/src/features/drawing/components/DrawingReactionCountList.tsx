import './DrawingReactionCountList.css';
import './drawingReactionStrip.css';

import paint from '@/assets/journal/paint.webp';
import { GameStatsReactionIcon } from '@/components/GameStatsPanel';
import { RankingHeading } from '@/features/room/components/RankingHeading';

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

/** Whole-game totals; the individual receipts live next to each artist in the ranking. */
export function DrawingReactionSummary({ counts }: { readonly counts: DrawingReactionCounts }) {
  return (
    <section className="drawing-reaction-summary">
      <RankingHeading art={paint} title="全局互动" />
      <DrawingReactionCountList counts={counts} look="labeled" />
    </section>
  );
}

/** Read-only reaction totals: one entry per type, zeros included, in display order. */
export function DrawingReactionCountList({
  counts,
  look,
}: {
  readonly counts: DrawingReactionCounts;
  readonly look: DrawingReactionCountLook;
}) {
  return (
    <span
      className="drawing-reaction-count-list drawing-reaction-strip"
      data-strip={look === 'labeled' || undefined}
      data-look={look}
    >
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
            <span>
              {DRAWING_REACTION_LABELS[type]}
              <span className="drawing-reaction-count-list-count">{counts[type]}</span>
            </span>
          </span>
        ),
      )}
    </span>
  );
}
