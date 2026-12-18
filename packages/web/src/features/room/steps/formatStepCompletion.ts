import { defineCopy, renderCopy } from '@game-judge/game-engine/platform/steps';

import type { RoomSettleCountdown } from '@/features/room/model/RoomPlayerActions';

const COPY = defineCopy({
  viewed: '已查看 {done}/{total}',
  votes: '已投 {done}/{total}',
  voteKind: '投票',
  voteOutcome: '结算',
});

/**
 * The status line that tells an actor how far a shared step has come: how many have viewed or how
 * many have voted. Once every vote is in, the settle countdown stands beside the step's keys
 * (`resolveStepSettleCountdown`), not in this line.
 */
export function formatStepCompletion(input: {
  readonly isActor: boolean;
  readonly progressKind: 'vote' | 'confirmation' | null;
  readonly progress: { readonly done: number; readonly total: number } | null;
}): string | null {
  const { progress } = input;
  if (!input.isActor || progress === null || input.progressKind === null) return null;
  if (input.progressKind === 'confirmation') {
    return progress.total <= 1 ? null : renderCopy(COPY.viewed, progress);
  }
  return renderCopy(COPY.votes, progress);
}

/** The armed settle countdown of a shared vote step, for its actors; null otherwise. */
export function resolveStepSettleCountdown(input: {
  readonly isActor: boolean;
  readonly progressKind: 'vote' | 'confirmation' | null;
  readonly deadlineMs: number | null;
}): RoomSettleCountdown | null {
  return input.isActor && input.progressKind === 'vote' && input.deadlineMs !== null
    ? { deadlineAt: input.deadlineMs, kind: COPY.voteKind, outcome: COPY.voteOutcome }
    : null;
}
