import './DrawingReactionChips.css';

import { Chip } from '@/components/Chip';
import { GameStatsReactionIcon } from '@/components/GameStatsPanel';
import type { KeySpec } from '@/components/keyPress';

import {
  DRAWING_REACTION_LABELS,
  DRAWING_REACTION_TYPES,
  type DrawingReaction,
} from '../model/drawingReactions';

export interface DrawingReactionChoice {
  readonly kind: DrawingReaction;
  readonly selected: boolean;
  readonly press: KeySpec;
}

/**
 * The one reaction chip group. Each chip shows the gift (「鲜花」) and is named 「送X」 to assistive
 * technology. `compact`: small chips with the gift alone, for a chip group that shares a row with
 * other content; `regular`: icon plus gift, filling its own row. A chip's name never changes once sent: the sent state is `aria-pressed`
 * and the pressed look, and the game disables all three. Availability, submission and the
 * recipient belong to the game.
 */
export function DrawingReactionChips({
  choices,
  size,
}: {
  readonly choices: readonly DrawingReactionChoice[];
  readonly size: 'compact' | 'regular';
}) {
  if (choices.length !== DRAWING_REACTION_TYPES.length) {
    throw new Error(
      `[FAIL-FAST] DrawingReactionChips: need ${DRAWING_REACTION_TYPES.length} choices, got ${choices.length}`,
    );
  }
  const compact = size === 'compact';
  return (
    <div className="drawing-reaction-chips" data-size={size} role="group" aria-label="本轮互动">
      {choices.map(({ kind, selected, press }) => {
        const label = DRAWING_REACTION_LABELS[kind];
        const name = `送${label}`;
        return (
          <Chip
            key={kind}
            size={compact ? 'sm' : undefined}
            pressed={selected}
            {...press}
            aria-label={name}
          >
            {compact ? (
              label
            ) : (
              <>
                <GameStatsReactionIcon kind={kind} />
                <span>{label}</span>
              </>
            )}
          </Chip>
        );
      })}
    </div>
  );
}
