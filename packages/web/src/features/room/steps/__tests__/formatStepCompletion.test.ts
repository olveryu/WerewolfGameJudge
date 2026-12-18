import { formatStepCompletion, resolveStepSettleCountdown } from '../formatStepCompletion';

const BASE = { isActor: true } as const;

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

  it('counts votes, also once every vote is in: the countdown is not in this line', () => {
    const vote = { ...BASE, progressKind: 'vote', progress: { done: 2, total: 3 } } as const;

    expect(formatStepCompletion(vote)).toBe('已投 2/3');
    expect(formatStepCompletion({ ...vote, progress: { done: 3, total: 3 } })).toBe('已投 3/3');
  });

  it('hands an armed vote countdown to the actors beside their keys', () => {
    expect(
      resolveStepSettleCountdown({ isActor: true, progressKind: 'vote', deadlineMs: 5000 }),
    ).toEqual({ deadlineAt: 5000, kind: '投票', outcome: '结算' });
    expect(
      resolveStepSettleCountdown({ isActor: true, progressKind: 'vote', deadlineMs: null }),
    ).toBeNull();
    expect(
      resolveStepSettleCountdown({ isActor: false, progressKind: 'vote', deadlineMs: 5000 }),
    ).toBeNull();
    expect(
      resolveStepSettleCountdown({ isActor: true, progressKind: 'confirmation', deadlineMs: 5000 }),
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
