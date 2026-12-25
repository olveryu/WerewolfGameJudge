import './DrawingReactionCountList.css';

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

/** Keep whole-game picture counts distinct from receipts attributed to individual drawers. */
export function DrawingReactionSummary(
  props:
    | { readonly kind: 'pictures'; readonly counts: DrawingReactionCounts }
    | {
        readonly kind: 'drawers';
        readonly rows: readonly {
          readonly seat: number;
          readonly displayName: string;
          readonly received: DrawingReactionCounts;
        }[];
      },
) {
  return (
    <section className="drawing-reaction-summary">
      <RankingHeading
        art={paint}
        title={props.kind === 'pictures' ? '画作互动' : '画手收到的互动'}
      />
      {props.kind === 'pictures' ? (
        <DrawingReactionCountList counts={props.counts} look="labeled" />
      ) : (
        <dl className="drawing-reaction-drawers">
          {props.rows.map(({ seat, displayName, received }) => (
            <div key={seat}>
              <dt>
                <bdi>{displayName}</bdi>
              </dt>
              <dd>
                <DrawingReactionCountList counts={received} look="icon" />
              </dd>
            </div>
          ))}
        </dl>
      )}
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
