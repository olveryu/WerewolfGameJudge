import type { ChipHue } from '@/components/Chip';

/** The reactions a viewer can send a drawing, in display order. */
export const DRAWING_REACTION_TYPES = ['flower', 'egg', 'tomato'] as const;
export type DrawingReaction = (typeof DRAWING_REACTION_TYPES)[number];
export const DRAWING_REACTION_LABELS: Readonly<Record<DrawingReaction, string>> = {
  flower: '鲜花',
  egg: '鸡蛋',
  tomato: '番茄',
};

/** Each reaction's hue: a flower is green, an egg yellow, a tomato red. */
export const DRAWING_REACTION_HUES: Readonly<Record<DrawingReaction, ChipHue>> = {
  flower: 'success',
  egg: 'warning',
  tomato: 'error',
};

/** How many of each reaction one drawing (or one drawer) received; every type present, 0 included. */
export type DrawingReactionCounts = Readonly<Record<DrawingReaction, number>>;

export const EMPTY_DRAWING_REACTION_COUNTS: DrawingReactionCounts = {
  flower: 0,
  egg: 0,
  tomato: 0,
};

/** Counts reactions by type. */
export function countDrawingReactions(reactions: Iterable<DrawingReaction>): DrawingReactionCounts {
  const counts: Record<DrawingReaction, number> = { ...EMPTY_DRAWING_REACTION_COUNTS };
  for (const reaction of reactions) counts[reaction] += 1;
  return counts;
}
