import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import { describePhaseDeadlineProtocol } from '../../../platform/room/__tests__/phaseDeadlineScenarios';
import { DRAWBLUFF_REASONS } from '../domain/decision';
import { projectDrawbluffMatch } from '../domain/matchView';
import { drawbluffEngine } from '../engine';
import { parseDrawbluffState } from '../state/parseState';
import { DEFAULT_DRAWBLUFF_CONFIG } from '../state/types';

const seats = [0, 1, 2, 3];
const scope = { gameSequence: 1, round: 1 };
const picture = { ...scope, pictureIndex: 0 };
const ready = { type: 'drawbluff.task.ready', stage: 'drawing', ...picture, ready: true } as const;
const blank = { type: 'drawbluff.task.empty', stage: 'drawing', ...picture } as const;
const due = { type: 'drawbluff.phase.settleExpired' } as const;
const reserve = { type: 'drawbluff.drawing.reserve', ...scope } as const;
function game(rounds = 1) {
  const session = createEngineSession(drawbluffEngine, {
    config: {
      ...DEFAULT_DRAWBLUFF_CONFIG,
      numberOfPlayers: 4,
      rounds,
      drawingLimitSeconds: 180,
      writingLimitSeconds: 41,
      votingLimitSeconds: 53,
    },
    parse: parseDrawbluffState,
  });
  session.send({ type: 'room.seat.fillBots' });
  session.send({ type: 'drawbluff.game.begin' });
  const deal = (round: number, prefix: string) =>
    session.sendAs(
      {
        type: 'drawbluff.words.dealt',
        gameSequence: 1,
        round,
        prompts: Array.from({ length: 12 }, (_, index) => `${prefix}${index}`),
      },
      session.systemContext('deal'),
    );
  deal(1, '题');
  const expire = () => {
    const cutoff = session.state.match?.deadlineAt;
    if (cutoff == null) throw new Error('Missing deadline');
    session.setNow(cutoff);
    session.sendAs(due, session.systemContext('settle'));
  };
  const choose = (seat: number) =>
    session.send({ type: 'drawbluff.word.choose', ...scope, word: `题${seat * 3}` }, 'host', seat);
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
  return { session, expire, choose, commit, deal };
}

it('chooses only from the missing seats’ own candidates after 15 seconds and records each once', () => {
  const { session, choose, expire } = game();
  const deadlineAt = session.now() + 15000;
  session.advance(7000);
  choose(1);
  expect(session.state.match?.deadlineAt).toBe(deadlineAt);
  const choices = session.state.match?.wordChoices;
  expire();
  expect(session.state.match?.artworks[1]?.prompt).toBe('题3');
  for (const seat of seats)
    expect(choices?.[seat]?.options).toContain(session.state.match?.artworks[seat]?.prompt);
  expect(session.effects.filter((e) => e.type === 'drawbluff.word.recordSeen')).toHaveLength(4);
  expect(session.state.match?.deadlineAt).toBe(deadlineAt + 180000);
});

it('locks at the last preparation, rejects earlier content and ignores the old alarm', () => {
  const { session, choose } = game();
  seats.forEach(choose);
  expect(session.decide(reserve, 'host', 1).kind).toBe('reject');
  session.send(ready, 'host', 0);
  session.send({ ...ready, ready: false }, 'host', 0);
  session.advance(177000);
  seats.forEach((seat) => session.send(ready, 'host', seat));
  expect(session.state.match).toMatchObject({ collecting: true, readySeats: [], deadlineAt: null });
  expect(session.decide(reserve, 'host', 1).kind).toBe('commit');
  session.advance(3000);
  expect(session.decideAs(due, session.systemContext('old')).kind).toBe('reject');
  expect(session.decide({ ...ready, ready: false }, 'host', 1).kind).toBe('reject');
  expect(session.state.match).toMatchObject({ collecting: true, readySeats: [], deadlineAt: null });
  expect(session.decideAs(due, session.systemContext('again')).kind).toBe('reject');
});

it('does not lose a painting on timeout; host skip and receipt are first-writer-wins', () => {
  const { session, choose, commit, expire } = game();
  seats.forEach(choose);
  expire();
  const skip = { type: 'drawbluff.task.skip', stage: 'drawing', ...picture, seat: 1 } as const;
  session.send(reserve, 'host', 1);
  const late = commit(1);
  expect(session.decide(skip, 'guest').kind).toBe('reject');
  expect(session.decide({ ...skip, pictureIndex: 1 }).kind).toBe('reject');
  session.send(skip);
  expect(session.decideAs(late, session.systemContext('late')).kind).toBe('reject');
  session.send(reserve, 'host', 0);
  const winning = commit(0);
  session.sendAs(winning, session.systemContext('media'));
  expect(session.decide({ ...skip, seat: 0 }).kind).toBe('reject');
  expect(session.decideAs(winning, session.systemContext('retry')).kind).toBe('reject');
  session.send(blank, 'host', 2);
  expect(projectDrawbluffMatch(session.state.match!, [])).toMatchObject({
    submittedDrawingSeats: [1, 0, 2],
    skippedSeats: [1, 2],
    privatePictures: [],
  });
  session.send(blank, 'host', 3);
  expect(session.state.match).toMatchObject({
    stage: 'writing',
    deadlineAt: session.now() + 41000,
  });
  expire();
  for (const seat of [1, 2, 3])
    session.send(
      { type: 'drawbluff.answer.submit', ...picture, text: seat === 3 ? '题0' : ' 同文 ' },
      'host',
      seat,
    );
  expect(session.state.match).toMatchObject({
    stage: 'reveal',
    deadlineAt: null,
    directSeats: [3],
    gains: { 0: 1000, 1: 0, 2: 0, 3: 1500 },
  });
  expect(session.state.match?.choices).toContainEqual(
    expect.objectContaining({ text: '同文', authorSeats: [1, 2] }),
  );
});

it('conceals coauthors, allows blank voters and abstains rather than guessing on timeout', () => {
  const { session, choose, commit, expire } = game();
  seats.forEach(choose);
  expire();
  for (const seat of seats) {
    session.send(reserve, 'host', seat);
    session.sendAs(commit(seat), session.systemContext('media'));
  }
  expire();
  for (const seat of [1, 2])
    session.send({ type: 'drawbluff.answer.submit', ...picture, text: '假' }, 'host', seat);
  session.send({ ...blank, stage: 'writing' }, 'host', 3);
  const match = session.state.match;
  if (!match) throw new Error('Missing vote');
  expect(match.deadlineAt).toBe(session.now() + 53000);
  const view = projectDrawbluffMatch(match, []);
  expect(view.choices.every((c) => c.isTruth === null && c.authorSeats.length === 0)).toBe(true);
  expect(view.submittedAnswerSeats).toEqual([]);
  expect(view.directSeats).toEqual([]);
  expect(view.voterCount).toBe(1);
  expire();
  expect(session.state.match).toMatchObject({
    stage: 'reveal',
    votes: [],
    gains: { 0: 0, 1: 0, 2: 0, 3: 0 },
  });
  session.send({ type: 'drawbluff.picture.advance', ...picture });
  expect(session.state.match).toMatchObject({
    stage: 'writing',
    pictureIndex: 1,
    deadlineAt: session.now() + 41000,
  });
});

it('finishes all-blank rounds without dealing a skipped prompt again', () => {
  const { session, choose, expire, deal } = game(2);
  seats.forEach(choose);
  expire();
  seats.forEach((seat) => session.send(blank, 'host', seat));
  expect(session.state.match?.stage).toBe('waitingWords');
  expect(() => deal(2, '题')).toThrow('repeated a previously used prompt');
  deal(2, '新题');
  expire();
  expire();
  seats.forEach((seat) => session.send({ ...blank, round: 2 }, 'host', seat));
  expect(session.state.phase.kind).toBe('ended');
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
    const { session, choose } = game();
    seats.forEach(choose);
    const cutoff = session.state.match?.deadlineAt;
    if (cutoff == null) throw new Error('Missing drawing deadline');
    return {
      deadlineAt: () => cutoff,
      hasAdvanced: () => session.state.match?.collecting === true,
      expireSettleAsUser: (nowMs) => session.decideAs(due, { ...session.context(), nowMs }),
      expireSettleAsSystem: (nowMs) => {
        session.setNow(nowMs);
        const context = session.systemContext('settle');
        const decision = session.decideAs(due, context);
        if (decision.kind === 'commit') session.sendAs(due, context);
        return decision;
      },
      expireWithStaleRevision: () => {
        throw new Error('Drawbluff settlement carries no revision');
      },
    };
  },
});
