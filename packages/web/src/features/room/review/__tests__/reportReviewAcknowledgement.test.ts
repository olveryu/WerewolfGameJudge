/**
 * reportReviewAcknowledgement: every decision the engine can return for a review
 * acknowledgement has one declared handling — success is silent, a stale round is info,
 * an eligibility disagreement reaches Sentry through the error pipeline without a toast,
 * and an actor the client never sends fails fast.
 */

import {
  REASON_CONTROLLED_SEAT_NOT_ALLOWED,
  REASON_GAME_IN_PROGRESS,
  REASON_REVIEW_IDENTITY_MISMATCH,
  REASON_REVIEW_NOT_ELIGIBLE,
  REASON_USER_ACTOR_REQUIRED,
} from '@game-judge/game-engine/platform/protocol/reasons';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { DispatchOutcome } from '@/platform/realtime/types';
import {
  domainRejectedRoomCommand,
  rejectedRoomCommand,
  successfulRoomCommand,
  testRoomState,
  undeliveredRoomCommand,
} from '@/test-utils/roomCommand';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import {
  reportReviewAcknowledgement,
  ReviewAcknowledgementRejectedError,
} from '../reportReviewAcknowledgement';

vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));
vi.mock('@/utils/logger', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/utils/logger')>();
  return {
    ...original,
    roomScreenLog: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});

const CONTEXT = { roomCode: '1234', roundKey: 'game-3', commandType: 'werewolf.review.complete' };
const STATE = testRoomState('werewolf');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('reportReviewAcknowledgement', () => {
  it('is silent on a committed success', () => {
    reportReviewAcknowledgement(successfulRoomCommand(STATE), CONTEXT);
    expect(roomScreenLog.info).not.toHaveBeenCalled();
    expect(handleError).not.toHaveBeenCalled();
  });

  it('logs info when the link epoch ends first', () => {
    reportReviewAcknowledgement({ kind: 'cancelled', commandId: 'ack-1' }, CONTEXT);
    expect(roomScreenLog.info).toHaveBeenCalledWith(
      'review acknowledgement cancelled with its link epoch',
      { ...CONTEXT, commandId: 'ack-1' },
    );
    expect(handleError).not.toHaveBeenCalled();
  });

  it.each([
    ['rejected', REASON_GAME_IN_PROGRESS],
    ['rejected', REASON_REVIEW_IDENTITY_MISMATCH],
    ['domainRejected', REASON_GAME_IN_PROGRESS],
    ['domainRejected', REASON_REVIEW_IDENTITY_MISMATCH],
  ] as const)('logs info when %s as %s: the next game already started', (kind, reason) => {
    const outcome: DispatchOutcome<BaseGameState<'werewolf'>> =
      kind === 'rejected'
        ? rejectedRoomCommand(reason, 'ack-1')
        : domainRejectedRoomCommand(STATE, reason, 'ack-1');
    reportReviewAcknowledgement(outcome, CONTEXT);
    expect(roomScreenLog.info).toHaveBeenCalledWith(
      'review acknowledgement outdated by the next game',
      { ...CONTEXT, commandId: 'ack-1', reason },
    );
    expect(handleError).not.toHaveBeenCalled();
  });

  it.each([REASON_REVIEW_NOT_ELIGIBLE, 'reason_the_engine_never_returns'])(
    'reports %s through the error pipeline without a toast',
    (reason) => {
      reportReviewAcknowledgement(rejectedRoomCommand(reason, 'ack-1'), CONTEXT);
      expect(roomScreenLog.info).toHaveBeenCalledWith('review acknowledgement rejected', {
        ...CONTEXT,
        commandId: 'ack-1',
        reason,
      });
      expect(handleError).toHaveBeenCalledOnce();
      const [error, options] = vi.mocked(handleError).mock.calls[0]!;
      expect(error).toBeInstanceOf(ReviewAcknowledgementRejectedError);
      expect(error).toMatchObject({
        message: `Review acknowledgement werewolf.review.complete rejected: ${reason}`,
        reason,
        commandType: 'werewolf.review.complete',
      });
      expect(options).toEqual({ label: '确认复盘', logger: roomScreenLog, feedback: false });
    },
  );

  it.each([REASON_CONTROLLED_SEAT_NOT_ALLOWED, REASON_USER_ACTOR_REQUIRED])(
    'fails fast on %s: the client never sends that actor',
    (reason) => {
      expect(() =>
        reportReviewAcknowledgement(rejectedRoomCommand(reason, 'ack-1'), CONTEXT),
      ).toThrow(`[FAIL-FAST] Review acknowledgement sent with an actor it never uses`);
    },
  );

  it.each([
    { kind: 'unavailable', commandId: 'ack-1' } as const,
    undeliveredRoomCommand('network', 'ack-1'),
  ])('fails fast when a durable acknowledgement settles as $kind', (outcome) => {
    expect(() => reportReviewAcknowledgement(outcome, CONTEXT)).toThrow(
      `[FAIL-FAST] Durable review acknowledgement settled as ${outcome.kind}`,
    );
  });
});
