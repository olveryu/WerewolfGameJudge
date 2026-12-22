import { defineCopy, renderCopy } from '@game-judge/game-engine/platform/steps';

const COPY = defineCopy({
  viewed: '已查看 {done}/{total}',
  votes: '已投 {done}/{total}',
});

/**
 * The status line that tells an actor how far a shared step has come: how many have viewed,
 * or how many have voted. The countdown belongs to the action zone.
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
