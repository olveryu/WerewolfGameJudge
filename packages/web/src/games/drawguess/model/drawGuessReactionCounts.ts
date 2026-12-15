import type {
  DrawGuessReaction,
  DrawGuessTurnRecord,
} from '@game-judge/game-engine/games/drawguess/public';

import {
  countDrawingReactions,
  DRAWING_REACTION_LABELS,
  DRAWING_REACTION_TYPES,
  type DrawingReaction,
  type DrawingReactionCounts,
  EMPTY_DRAWING_REACTION_COUNTS,
} from '@/features/drawing/model/drawingReactions';

/** Counts one turn's reactions by type; the drawer is the recipient. */
export function countDrawGuessRoundReactionReceipts(
  reactionsBySeat: Readonly<Record<number, DrawGuessReaction>>,
): DrawingReactionCounts {
  return countDrawingReactions(Object.values(reactionsBySeat));
}

/** Aggregates every completed turn's reactions by the seat that received them. */
export function countDrawGuessReactionReceiptsByDrawer(
  turns: readonly Pick<DrawGuessTurnRecord, 'drawerSeat' | 'reactionsBySeat'>[],
): Readonly<Record<number, DrawingReactionCounts>> {
  const countsByDrawer: Record<number, DrawingReactionCounts> = {};
  for (const turn of turns) {
    const received = countDrawGuessRoundReactionReceipts(turn.reactionsBySeat);
    const next: Record<DrawingReaction, number> = {
      ...(countsByDrawer[turn.drawerSeat] ?? EMPTY_DRAWING_REACTION_COUNTS),
    };
    for (const type of DRAWING_REACTION_TYPES) next[type] += received[type];
    countsByDrawer[turn.drawerSeat] = next;
  }
  return countsByDrawer;
}

export function formatDrawGuessReactionCounts(counts: DrawingReactionCounts): string {
  return DRAWING_REACTION_TYPES.map(
    (type) => `${DRAWING_REACTION_LABELS[type]} ${counts[type]}`,
  ).join(' · ');
}
