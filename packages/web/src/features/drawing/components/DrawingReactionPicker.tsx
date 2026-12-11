import './DrawingReactionPicker.css';

import type { ReactNode } from 'react';

import { Chip } from '@/components/Chip';
import { GameStatsReactionIcon } from '@/components/GameStatsPanel';
import type { KeySpec } from '@/components/keyPress';

export const DRAWING_REACTION_TYPES = ['flower', 'egg', 'tomato'] as const;
export type DrawingReaction = (typeof DRAWING_REACTION_TYPES)[number];
export const DRAWING_REACTION_LABELS: Readonly<Record<DrawingReaction, string>> = {
  flower: '鲜花',
  egg: '鸡蛋',
  tomato: '番茄',
};

/** Shared presentation; the game owns availability, submission, and the recipient. */
export function DrawingReactionPicker({
  choices,
  hint,
  entry,
}: {
  readonly choices: readonly {
    readonly kind: DrawingReaction;
    readonly selected: boolean;
    readonly press: KeySpec;
  }[];
  readonly hint: string;
  readonly entry: ReactNode | null;
}) {
  const inline = entry !== null;
  return (
    <div className="drawing-reactions" data-layout={inline ? 'inline' : 'row'}>
      <div className="drawing-reaction-row">
        {inline && <div className="drawing-reaction-entry">{entry}</div>}
        <div className="drawing-reaction-controls" role="group" aria-label="本轮互动">
          {choices.map(({ kind, selected, press }) => {
            const label = DRAWING_REACTION_LABELS[kind];
            const name = selected ? `已送${label}` : `送${label}`;
            return (
              <Chip
                key={kind}
                size={inline ? 'sm' : undefined}
                pressed={selected}
                {...press}
                aria-label={inline ? name : undefined}
              >
                {inline ? (
                  label
                ) : (
                  <>
                    <GameStatsReactionIcon kind={kind} />
                    <span>{name}</span>
                  </>
                )}
              </Chip>
            );
          })}
        </div>
      </div>
      <p className="drawing-reaction-hint">{hint}</p>
    </div>
  );
}
