import type { AvalonBallot, AvalonPlay } from '@game-judge/game-engine/games/avalon/public';

/**
 * The `actionKey`s Avalon's own room keys submit with, so the room's single-flight submission can
 * tell which key started a command and draw that key busy (`commandSubmitKey`, keyPress.ts).
 */
export const AVALON_ACTION_KEYS = {
  vote: (ballot: AvalonBallot) => `avalon-vote-${ballot}`,
  questPlay: (play: AvalonPlay) => `avalon-quest-${play}`,
  ladyAcknowledge: 'avalon-lady-acknowledge',
  /** The assassin's endgame accusation or early strike, confirmed in the action zone. */
  strike: (mode: 'accuse' | 'earlyStrike') => `avalon-strike-${mode}`,
  /** The lady of the lake's check, confirmed in the action zone. */
  ladyCheck: 'avalon-lady-check',
  retrySettle: 'avalon-retry-settle',
  /** The team picker's confirm: the preselect or the final team. */
  teamPick: (kind: 'preselect' | 'final') => `avalon-team-${kind}`,
} as const;
