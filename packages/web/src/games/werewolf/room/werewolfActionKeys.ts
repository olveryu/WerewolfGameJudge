/**
 * The `actionKey`s Werewolf's own room keys submit with, so the room's single-flight submission
 * can tell which key started a command and draw that key busy (`commandSubmitKey`, keyPress.ts).
 */
export const WEREWOLF_ACTION_KEYS = {
  boardUpvote: (targetUserId: string) => `werewolf-board-upvote:${targetUserId}`,
  boardWithdraw: 'werewolf-board-withdraw',
  boardAdopt: (nominatorUserId: string) => `werewolf-board-adopt:${nominatorUserId}`,
  retrySettle: 'werewolf-retry-settle',
  reviewShare: 'werewolf-review-share',
  selectMvp: 'select-mvp',
} as const;
