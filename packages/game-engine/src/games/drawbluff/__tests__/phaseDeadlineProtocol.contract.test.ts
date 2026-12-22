import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import { describePhaseDeadlineProtocol } from '../../../platform/room/__tests__/phaseDeadlineScenarios';
import { DRAWBLUFF_REASONS } from '../domain/decision';
import { drawbluffEngine } from '../engine';
import { parseDrawbluffState } from '../state/parseState';
import { DEFAULT_DRAWBLUFF_CONFIG } from '../state/types';

function armedDrawing() {
  const session = createEngineSession(drawbluffEngine, {
    config: { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers: 4 },
    parse: parseDrawbluffState,
  });
  session.send({ type: 'room.seat.fillBots' });
  session.send({ type: 'drawbluff.game.begin' });
  const scope = { gameSequence: session.state.gameSequence, round: 1 };
  session.sendAs(
    {
      type: 'drawbluff.words.dealt',
      ...scope,
      prompts: Array.from({ length: 12 }, (_, index) => `题${index}`),
    },
    session.systemContext('deal'),
  );
  for (const seat of [0, 1, 2, 3])
    session.send({ type: 'drawbluff.word.choose', ...scope, word: `题${seat * 3}` }, 'host', seat);
  const reserve = { type: 'drawbluff.drawing.reserve', ...scope } as const;
  const commit = (seat: number) => {
    const entryId = session.state.match?.artworks[seat]?.reservation?.entryId;
    if (!entryId) throw new Error('Missing reservation');
    return {
      type: 'drawbluff.drawing.committed',
      ...scope,
      seat,
      media: { entryId, objectKey: `key-${entryId}`, byteLength: 1, sha256: 'a'.repeat(64) },
    } as const;
  };
  for (const seat of [0, 1, 2, 3]) {
    session.send(reserve, 'host', seat);
    session.sendAs(commit(seat), session.systemContext('media'));
  }
  const deadlineAt = session.state.match?.deadlineAt;
  if (deadlineAt == null) throw new Error('Missing drawing countdown');
  return { session, reserve, commit, deadlineAt };
}

describePhaseDeadlineProtocol({
  game: 'drawbluff',
  expectations: {
    notExpiredReason: DRAWBLUFF_REASONS.deadline,
    hasSettleCommand: true,
    stalePolicy: 'none',
    staleReason: null,
    dispatchAdvances: true,
  },
  makeSession() {
    const { session, deadlineAt } = armedDrawing();
    const command = { type: 'drawbluff.phase.settleExpired' } as const;
    return {
      deadlineAt: () => deadlineAt,
      hasAdvanced: () => session.state.match?.stage === 'writing',
      expireSettleAsUser: (nowMs) => session.decideAs(command, { ...session.context(), nowMs }),
      expireSettleAsSystem: (nowMs) => {
        session.setNow(nowMs);
        const context = session.systemContext('settle');
        const decision = session.decideAs(command, context);
        if (decision.kind === 'commit') session.sendAs(command, context);
        return decision;
      },
      expireWithStaleRevision: () => {
        throw new Error('Drawbluff settlement carries no revision');
      },
    };
  },
});

it('rejects an in-flight bot replacement at the cutoff without losing its confirmed media', () => {
  const { session, reserve, commit, deadlineAt } = armedDrawing();
  const previous = session.state.match?.artworks[2]?.media;
  session.setNow(deadlineAt - 1);
  session.send(reserve, 'host', 2);
  session.setNow(deadlineAt);
  expect(session.decideAs(commit(2), session.systemContext('late'))).toEqual({
    kind: 'reject',
    reason: DRAWBLUFF_REASONS.deadline,
  });
  session.sendAs({ type: 'drawbluff.phase.settleExpired' }, session.systemContext('settle'));
  expect(session.state.match?.artworks[2]).toMatchObject({ media: previous, reservation: null });
});
