import type {
  DrawGuessReaction,
  DrawGuessTurnRecord,
} from '@game-judge/game-engine/games/drawguess/public';

import {
  countDrawingReactions,
  type DrawingReactionCounts,
  drawingReceipts,
} from '@/features/drawing/model/drawingReactions';

/** Counts one turn's reactions by type; the drawer is the recipient. */
export function countDrawGuessRoundReactionReceipts(
  reactionsBySeat: Readonly<Record<number, DrawGuessReaction>>,
): DrawingReactionCounts {
  return countDrawingReactions(Object.values(reactionsBySeat));
}

/** Translate completed turns to shared picture receipts. */
export function drawGuessReceipts(
  turns: readonly Pick<DrawGuessTurnRecord, 'drawerSeat' | 'reactionsBySeat'>[],
) {
  return drawingReceipts(
    turns.map(({ drawerSeat, reactionsBySeat }) => ({
      artistSeat: drawerSeat,
      reactions: reactionsBySeat,
    })),
  );
}
