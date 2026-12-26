import type { RoomTally } from '../model/RoomBoardStatus';

/**
 * The status line that tells an actor how far a shared step has come: how many have viewed,
 * or how many have voted. An armed vote replaces the tally with the step timer.
 */
export function formatStepCompletion(input: {
  readonly isActor: boolean;
  readonly voteDeadlineAt: number | null;
  readonly progressKind: 'vote' | 'confirmation' | null;
  readonly progress: { readonly done: number; readonly total: number } | null;
}): Extract<RoomTally, { label: '已查看' | '已投' }> | null {
  const { progress } = input;
  if (!input.isActor || progress === null || input.progressKind === null) return null;
  if (input.progressKind === 'confirmation') {
    return progress.total <= 1
      ? null
      : { label: '已查看', current: progress.done, total: progress.total, unit: '人' };
  }
  return input.voteDeadlineAt === null
    ? { label: '已投', current: progress.done, total: progress.total, unit: '票' }
    : null;
}
