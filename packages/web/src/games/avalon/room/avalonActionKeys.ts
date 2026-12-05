import type { AvalonBallot, AvalonPlay } from '@game-judge/game-engine/games/avalon/public';

/**
 * The `actionKey`s Avalon's own room keys submit with, so the room's single-flight submission can
 * tell which key started a command and draw that key busy (`commandKeyPress`, keyPress.ts).
 */
export const AVALON_ACTION_KEYS = {
  vote: (ballot: AvalonBallot) => `avalon-vote-${ballot}`,
  questPlay: (play: AvalonPlay) => `avalon-quest-${play}`,
  ladyAcknowledge: 'avalon-lady-acknowledge',
  retrySettle: 'avalon-retry-settle',
} as const;
