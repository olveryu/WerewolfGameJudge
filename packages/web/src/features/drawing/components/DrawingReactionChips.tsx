import './DrawingReactionChips.css';
import './drawingReactionStrip.css';

import { Chip } from '@/components/Chip';
import { GameStatsReactionIcon } from '@/components/GameStatsPanel';
import type { KeySpec } from '@/components/keyPress';
import { TESTIDS } from '@/testids';

import {
  DRAWING_REACTION_HUES,
  DRAWING_REACTION_LABELS,
  DRAWING_REACTION_TYPES,
  type DrawingReaction,
  type DrawingReactionCounts,
} from '../model/drawingReactions';

export interface DrawingReactionChoice {
  readonly kind: DrawingReaction;
  readonly selected: boolean;
  readonly press: KeySpec;
}

/**
 * The one reaction chip group. Each chip shows the gift (「鲜花」) and is named 「送X」 to assistive
 * technology. `compact`: caption under the painting when sharing a row with other content;
 * `regular`: caption next to the painting, filling its own row. Only reveals include counts.
 * The sent state is `aria-pressed` and the pressed look in the reaction's own hue, and the
 * game disables all three; the two not sent lie flat (the chip's hue rules).
 * Availability, submission and the recipient belong to the game.
 */
export function DrawingReactionChips({
  choices,
  size,
  counts,
}: {
  readonly choices: readonly DrawingReactionChoice[];
  readonly size: 'compact' | 'regular';
  readonly counts?: DrawingReactionCounts | null;
}) {
  if (choices.length !== DRAWING_REACTION_TYPES.length) {
    throw new Error(
      `[FAIL-FAST] DrawingReactionChips: need ${DRAWING_REACTION_TYPES.length} choices, got ${choices.length}`,
    );
  }
  const compact = size === 'compact';
  return (
    <div
      className="drawing-reaction-chips drawing-reaction-strip"
      data-strip={!compact || undefined}
      data-size={size}
      data-testid={TESTIDS.drawingReactionChips}
      role="group"
      aria-label="本轮互动"
    >
      {choices.map(({ kind, selected, press }) => {
        const label = DRAWING_REACTION_LABELS[kind];
        const name = `送${label}`;
        return (
          <Chip
            key={kind}
            illustrated
            size={compact ? 'sm' : undefined}
            pressed={selected}
            hue={DRAWING_REACTION_HUES[kind]}
            {...press}
            aria-label={counts ? `${name}，已收到 ${counts[kind]}` : name}
            data-testid={TESTIDS.drawingReactionChoice(kind)}
          >
            <GameStatsReactionIcon kind={kind} />
            <span>
              {label}
              {counts && ` ${counts[kind]}`}
            </span>
          </Chip>
        );
      })}
    </div>
  );
}
