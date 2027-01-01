import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import { describePhaseDeadlineProtocol } from '../../../platform/room/__tests__/phaseDeadlineScenarios';
import { DRAWBLUFF_REASONS } from '../domain/decision';
import { projectDrawbluffMatch } from '../domain/matchView';
import { drawbluffEngine } from '../engine';
import { parseDrawbluffState } from '../state/parseState';
import { DEFAULT_DRAWBLUFF_CONFIG } from '../state/types';

function armedDrawing(
  stageLimitSeconds: number | null = null,
  submitted = [0, 1, 2, 3],
  rounds = 1,
) {
  const session = createEngineSession(drawbluffEngine, {
    config: { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers: 4, stageLimitSeconds, rounds },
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
  for (const seat of submitted) {
    session.send(reserve, 'host', seat);
    session.sendAs(commit(seat), session.systemContext('media'));
  }
  const deadlineAt = session.state.match?.deadlineAt;
  if (deadlineAt == null) throw new Error('Missing drawing countdown');
  const expire = () => {
    const cutoff = session.state.match?.deadlineAt;
    if (cutoff == null) throw new Error('Missing deadline');
    session.setNow(cutoff);
    session.sendAs({ type: 'drawbluff.phase.settleExpired' }, session.systemContext('settle'));
  };
  return { session, reserve, commit, deadlineAt, expire, scope };
}

it('times each submitted picture independently and scores only confirmed answers and votes', () => {
  const { session, scope, deadlineAt, expire } = armedDrawing(30, [1, 3]);
  expect(deadlineAt).toBe(session.now() + 30_000);
  expect(session.effects.at(-1)).toMatchObject({
    type: 'drawbluff.settle.due',
    payload: { ...scope, phase: 'drawing', deadlineAt },
  });
  expire();
  const writing = session.state.match;
  if (!writing) throw new Error('Missing match');
  expect(projectDrawbluffMatch(writing, [])).toMatchObject({
    stage: 'writing',
    currentPicture: { artistSeat: 1 },
    pictureCount: 2,
    deadlineAt: deadlineAt + 30_000,
  });
  const picture = { ...scope, pictureIndex: 0 };
  const answer = { type: 'drawbluff.answer.submit', ...picture, text: '旧答案' } as const;
  session.send(answer, 'host', 0);
  session.advance(29_999);
  session.send({ ...answer, text: '新答案' }, 'host', 0);
  session.advance(1);
  session.expectReject(answer, DRAWBLUFF_REASONS.deadline, 'host', 0);
  expire();
  expect(session.state.match?.deadlineAt).toBe(session.now() + 30_000);
  const options = session.state.match?.choices;
  expect(options).toHaveLength(2);
  const fake = options?.find((choice) => choice.text === '新答案');
  if (!fake) throw new Error('Missing replacement answer');
  const vote = { type: 'drawbluff.vote.submit', ...picture, optionId: fake.id } as const;
  session.send(vote, 'host', 2);
  session.advance(30_000);
  session.expectReject(vote, DRAWBLUFF_REASONS.deadline, 'host', 3);
  expire();
  expect(session.state.match).toMatchObject({
    stage: 'reveal',
    deadlineAt: null,
    scores: { 0: 500, 1: 0, 2: 0, 3: 0 },
    votes: [{ seat: 2, optionId: fake.id }],
  });
  session.send({ type: 'drawbluff.picture.advance', ...picture });
  expect(session.state.match).toMatchObject({
    stage: 'writing',
    pictureIndex: 1,
    deadlineAt: session.now() + 30_000,
  });
  expire();
  expect(session.state.match).toMatchObject({
    stage: 'reveal',
    choices: [{ authorSeat: null, text: '题9' }],
    deadlineAt: null,
    gains: { 0: 0, 1: 0, 2: 0, 3: 0 },
  });
  session.send({ type: 'drawbluff.picture.advance', ...scope, pictureIndex: 1 });
  expect(session.state.match?.stage).toBe('ended');
  expect(session.state.match?.history).toHaveLength(2);
});

it('advances an empty drawing round without replaying its prompts and ends the last one', () => {
  const { session, expire, scope } = armedDrawing(60, [], 2);
  expire();
  expect(session.state.match).toMatchObject({ stage: 'waitingWords', round: 2, deadlineAt: null });
  expect(session.effects.at(-1)).toMatchObject({
    type: 'drawbluff.words.deal',
    payload: { ...scope, round: 2 },
  });
  const next = { ...scope, round: 2 };
  const deal = (prefix: string) =>
    session.sendAs(
      {
        type: 'drawbluff.words.dealt',
        ...next,
        prompts: Array.from({ length: 12 }, (_, index) => `${prefix}${index}`),
      },
      session.systemContext('deal'),
    );
  expect(() => deal('题')).toThrow('repeated a previously used prompt');
  deal('新题');
  for (const seat of [0, 1, 2, 3])
    session.send({ type: 'drawbluff.word.choose', ...next, word: `新题${seat * 3}` }, 'host', seat);
  expire();
  expect(session.state.phase.kind).toBe('ended');
  expect(session.state.match).toMatchObject({ history: [], artworks: [], deadlineAt: null });
});

it('shortens an early full submission but never extends a near cutoff', () => {
  const early = armedDrawing(60);
  expect(early.deadlineAt).toBe(early.session.now() + 5000);
  const { session, deadlineAt, reserve, commit } = armedDrawing(60, [0, 1, 2]);
  session.setNow(deadlineAt - 1000);
  session.send(reserve, 'host', 3);
  session.sendAs(commit(3), session.systemContext('last'));
  expect(session.state.match?.deadlineAt).toBe(deadlineAt);
  expect(session.effects.filter((effect) => effect.type === 'drawbluff.settle.due')).toHaveLength(
    1,
  );
});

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
