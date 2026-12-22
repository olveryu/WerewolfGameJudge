import { formatStepCompletion } from '../formatStepCompletion';

const BASE = { isActor: true, voteDeadlineAt: null } as const;

describe('formatStepCompletion', () => {
  it('counts viewers of a shared view step and stays silent for a single viewer', () => {
    expect(
      formatStepCompletion({
        ...BASE,
        progressKind: 'confirmation',
        progress: { done: 3, total: 12 },
      }),
    ).toBe('已查看 3/12');
    expect(
      formatStepCompletion({
        ...BASE,
        progressKind: 'confirmation',
        progress: { done: 0, total: 1 },
      }),
    ).toBeNull();
  });

  it('shows the count only until the vote countdown is armed', () => {
    const vote = { ...BASE, progressKind: 'vote', progress: { done: 2, total: 3 } } as const;

    expect(formatStepCompletion(vote)).toBe('已投 2/3');
    expect(
      formatStepCompletion({ ...vote, progress: { done: 3, total: 3 }, voteDeadlineAt: 5000 }),
    ).toBeNull();
  });

  it('says nothing to a non-actor or for a step without shared progress', () => {
    const progress = { done: 1, total: 3 };

    expect(
      formatStepCompletion({ ...BASE, isActor: false, progressKind: 'vote', progress }),
    ).toBeNull();
    expect(formatStepCompletion({ ...BASE, progressKind: null, progress })).toBeNull();
  });
});
