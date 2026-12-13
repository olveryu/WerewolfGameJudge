import {
  DRAWGUESS_REACTIONS,
  type DrawGuessReaction,
} from '@game-judge/game-engine/games/drawguess/public';
import type { ReactNode } from 'react';

import { DrawingReactionPicker } from '@/features/drawing/components/DrawingReactionPicker';
import { DRAWING_REACTION_LABELS } from '@/features/drawing/model/drawingReactions';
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
}: {
  readonly drawerSeat: number;
  readonly reactionsBySeat: Readonly<Record<number, DrawGuessReaction>>;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly phaseRevision: number;
  readonly turnIndex: number;
  readonly submit: DrawGuessRoomScreenState['submit'];
  /**
   * The guess log entry the chips share their row with (the narrow drawing layout): the chips sit
   * at its trailing end as small chips that name only the gift. Null: the chips fill their own row.
   */
  readonly entry: ReactNode | null;
}) {
  const myReaction = effectiveSeat === null ? undefined : reactionsBySeat[effectiveSeat];
  const canSend =
    effectiveSeat !== null && effectiveSeat !== drawerSeat && myReaction === undefined;
  const actionHint =
    effectiveSeat === drawerSeat
      ? '画手不能给本轮作画送互动'
      : effectiveSeat === null
        ? '入座后可送出一次互动'
        : myReaction !== undefined
          ? '本轮已送出互动'
          : '非画手每人每轮可送出一次互动';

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
      hint={actionHint}
      choices={DRAWGUESS_REACTIONS.map((kind) => ({
        kind,
        selected: myReaction === kind,
        press: { submit: reactionKey(kind, DRAWING_REACTION_LABELS[kind]), disabled: !canSend },
      }))}
    />
  );
}
