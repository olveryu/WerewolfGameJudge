import { REASON_CONTROLLED_SEAT_NOT_ALLOWED } from '../../../platform/protocol/reasons';
import {
  describePhaseDeadlineProtocol,
  type PhaseDeadlineSession,
} from '../../../platform/room/__tests__/phaseDeadlineScenarios';
import { DRAWBLUFF_REASONS } from '../domain/decision';
import { drawbluffArmedVoteSession } from './votingSession';

function makeSession(): PhaseDeadlineSession {
  const { session, deadlineAt } = drawbluffArmedVoteSession();
  const command = { type: 'drawbluff.phase.settleExpired' } as const;
  return {
    expireSettleAsSystem: (nowMs) => {
      session.setNow(nowMs);
      const context = session.systemContext('settle');
      const decision = session.decideAs(command, context);
      if (decision.kind === 'commit') session.sendAs(command, context);
      return decision;
    },
    expireSettleAsUser: (nowMs) => {
      session.setNow(nowMs);
      return session.decide(command, 'host');
    },
    expireWithStaleRevision: () => {
      throw new Error('Expiry has no revision');
    },
    deadlineAt: () => deadlineAt,
    hasAdvanced: () => session.state.match?.stage !== 'voting',
  };
}

describePhaseDeadlineProtocol({
  game: 'drawbluff',
  makeSession,
  expectations: {
    notExpiredReason: DRAWBLUFF_REASONS.deadline,
    hasSettleCommand: true,
    stalePolicy: 'none',
    staleReason: null,
    dispatchAdvances: true,
  },
});

describe('drawbluff.phase.retrySettle (host self-rescue)', () => {
  it('allows only the uncontrolled host to reveal an overdue vote settle', () => {
    const { session, deadlineAt } = drawbluffArmedVoteSession();
    const retry = { type: 'drawbluff.phase.retrySettle' } as const;
    session.setNow(deadlineAt - 1);
    session.expectReject(retry, DRAWBLUFF_REASONS.deadline, 'host');
    session.setNow(deadlineAt);
    session.expectReject(retry, DRAWBLUFF_REASONS.notHostRetrySettle, 'u1');
    session.expectReject(retry, REASON_CONTROLLED_SEAT_NOT_ALLOWED, 'host', 0);
    session.send(retry, 'host');
    expect(session.state.match?.stage).toBe('reveal');
  });
});
