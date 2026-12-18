import { describe, expect, it, vi } from 'vitest';

import { applyReadySeat, decideReadyCountdown } from '../readyCountdown';
import { SETTLE_COUNTDOWN_MS } from '../settleCountdown';

const NOW = 10_000;

function decide(overrides: Partial<Parameters<typeof decideReadyCountdown>[0]>) {
  return decideReadyCountdown({
    readySeats: [],
    seat: 0,
    isReady: true,
    requiredCount: 3,
    armedDeadlineAt: null,
    nowMs: NOW,
    ...overrides,
  });
}

describe('applyReadySeat', () => {
  it('keeps the ready set strictly ascending whatever the arrival order', () => {
    expect(applyReadySeat([2], 0, true)).toEqual([0, 2]);
    expect(applyReadySeat([0, 2], 1, true)).toEqual([0, 1, 2]);
    expect(applyReadySeat([0, 2], 3, true)).toEqual([0, 2, 3]);
    expect(applyReadySeat([0, 1, 2], 1, false)).toEqual([0, 2]);
  });
});

describe('decideReadyCountdown', () => {
  it('marks a seat done without arming while others are still editing', () => {
    expect(decide({ readySeats: [1], seat: 0 })).toEqual({
      kind: 'changed',
      readySeats: [0, 1],
      deadlineAt: null,
      armed: false,
    });
  });

  it('arms the shared 5 s countdown when the last seat is done', () => {
    expect(decide({ readySeats: [0, 2], seat: 1 })).toEqual({
      kind: 'changed',
      readySeats: [0, 1, 2],
      deadlineAt: NOW + SETTLE_COUNTDOWN_MS,
      armed: true,
    });
  });

  it('clears the countdown on 「继续编辑」 and arms a fresh one once every seat is done again', () => {
    const armedAt = NOW - 2_000 + SETTLE_COUNTDOWN_MS;
    expect(
      decide({ readySeats: [0, 1, 2], seat: 1, isReady: false, armedDeadlineAt: armedAt }),
    ).toEqual({ kind: 'changed', readySeats: [0, 2], deadlineAt: null, armed: false });
    expect(decide({ readySeats: [0, 2], seat: 1, armedDeadlineAt: null })).toMatchObject({
      deadlineAt: NOW + SETTLE_COUNTDOWN_MS,
      armed: true,
    });
  });

  it('changes nothing for a repeated mark', () => {
    expect(decide({ readySeats: [0], seat: 0 })).toEqual({ kind: 'unchanged' });
    expect(decide({ readySeats: [], seat: 0, isReady: false })).toEqual({ kind: 'unchanged' });
  });

  it('checks a done mark with the caller’s 「完成时校验」, never a withdrawal', () => {
    const validateReady = vi.fn(() => 'duplicate');
    expect(decide({ readySeats: [1], seat: 0, validateReady })).toEqual({
      kind: 'rejected',
      reason: 'duplicate',
    });
    expect(decide({ readySeats: [0], seat: 0, isReady: false, validateReady })).toMatchObject({
      kind: 'changed',
      readySeats: [],
    });
    expect(validateReady).toHaveBeenCalledOnce();
  });
});
