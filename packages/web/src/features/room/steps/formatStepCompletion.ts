import { defineCopy } from '@game-judge/game-engine/platform/steps';

import type { RoomTally } from '../model/RoomBoardStatus';

const COPY = defineCopy({
  viewed: '已查看',
  voted: '已投',
  peopleUnit: '人',
  voteUnit: '票',
});

type StepCompletion = Extract<RoomTally, { label: typeof COPY.viewed | typeof COPY.voted }>;

/** Text for action messages that cannot render the structured tally directly. */
export function formatStepCompletionMessage(completion: StepCompletion | null): string | null {
  return completion
    ? `${completion.label} ${completion.current} / ${completion.total} ${completion.unit}`
    : null;
}

/**
 * The status line that tells an actor how far a shared step has come: how many have viewed,
 * or how many have voted. An armed vote replaces the tally with the step timer.
 */
export function formatStepCompletion(input: {
  readonly isActor: boolean;
  readonly voteDeadlineAt: number | null;
  readonly progressKind: 'vote' | 'confirmation' | null;
  readonly progress: { readonly done: number; readonly total: number } | null;
}): StepCompletion | null {
  const { progress } = input;
  if (!input.isActor || progress === null || input.progressKind === null) return null;
  if (input.progressKind === 'confirmation') {
    return progress.total <= 1
      ? null
      : {
          label: COPY.viewed,
          current: progress.done,
          total: progress.total,
          unit: COPY.peopleUnit,
        };
  }
  return input.voteDeadlineAt === null
    ? { label: COPY.voted, current: progress.done, total: progress.total, unit: COPY.voteUnit }
    : null;
}
