import {
  DRAWGUESS_REACTIONS,
  type DrawGuessReaction,
} from '@game-judge/game-engine/games/drawguess/public';
import type { ReactNode } from 'react';

import { DrawingReactionPicker } from '@/features/drawing/components/DrawingReactionPicker';
import {
  countDrawingReactions,
  DRAWING_REACTION_LABELS,
} from '@/features/drawing/model/drawingReactions';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';

import type { DrawGuessRoomScreenState } from '../hooks/useDrawGuessRoomState';

export function DrawGuessReactionPicker({
  drawerSeat,
  reactionsBySeat,
  effectiveSeat,
  controlledSeat,
  phaseRevision,
  turnIndex,
  submit,
  entry,
  reveal = false,
}: {
  readonly drawerSeat: number;
  readonly reactionsBySeat: Readonly<Record<number, DrawGuessReaction>>;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly phaseRevision: number;
  readonly turnIndex: number;
  readonly submit: DrawGuessRoomScreenState['submit'];
  readonly entry: ReactNode | null;
  readonly reveal?: boolean;
}) {
  const myReaction = effectiveSeat === null ? undefined : reactionsBySeat[effectiveSeat];
  const canSend = effectiveSeat !== null && myReaction === undefined;

  const reactionKey = (reaction: DrawGuessReaction, label: string) =>
    commandSubmitKey(`drawguess-reaction-${reaction}`, `送出${label}`, (actionKey) =>
      submit(
        `送出${label}`,
        {
          type: 'drawguess.reaction.send',
          phaseRevision,
          turnIndex,
          reaction,
        },
        { controlledSeat, actionKey },
      ),
    );

  return (
    <DrawingReactionPicker
      entry={entry}
      counts={reveal ? countDrawingReactions(Object.values(reactionsBySeat)) : null}
      choices={
        effectiveSeat === drawerSeat
          ? null
          : DRAWGUESS_REACTIONS.map((kind) => ({
              kind,
              selected: myReaction === kind,
              press: {
                submit: reactionKey(kind, DRAWING_REACTION_LABELS[kind]),
                disabled: !canSend,
              },
            }))
      }
    />
  );
}
