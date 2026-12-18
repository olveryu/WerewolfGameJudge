/** Exercises Drawbluff through authoritative commands, never injecting progressed state. */

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import {
  REASON_CONTROLLED_SEAT_NOT_ALLOWED,
  REASON_NOT_HOST,
} from '../../../platform/protocol/reasons';
import { SETTLE_COUNTDOWN_MS } from '../../../platform/room/settleCountdown';
import type { DrawbluffCommand } from '../commands/types';
import { DRAWBLUFF_REASONS } from '../domain/decision';
import { drawbluffEngine, endDrawbluffGame } from '../engine';
import { parseDrawbluffState } from '../state/parseState';
import {
  DEFAULT_DRAWBLUFF_CONFIG,
  type DrawbluffConfig,
  type DrawbluffState,
} from '../state/types';
import { drawbluffVotingSession } from './votingSession';

function game(
  configOverrides: Partial<DrawbluffConfig> = {},
  humanCount?: number,
  fillRemainingSeats = true,
) {
  const numberOfPlayers =
    configOverrides.numberOfPlayers ?? DEFAULT_DRAWBLUFF_CONFIG.numberOfPlayers;
  const session = createEngineSession(drawbluffEngine, {
    config: { ...DEFAULT_DRAWBLUFF_CONFIG, ...configOverrides },
    parse: parseDrawbluffState,
  });
  const send = (command: DrawbluffCommand, userId = 'host', controlledSeat: number | null = null) =>
    session.send(command, userId, controlledSeat);
  const decideAs = (
    command: DrawbluffCommand,
    userId = 'host',
    controlledSeat: number | null = null,
  ) => session.decide(command, userId, controlledSeat);
  const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
  const seatCount = humanCount ?? numberOfPlayers;
  for (let seat = 0; seat < seatCount; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
  }
  if (humanCount !== undefined && humanCount < numberOfPlayers && fillRemainingSeats) {
    send({ type: 'room.seat.fillBots' });
  }
  return {
    get state(): DrawbluffState {
      return session.state;
    },
    effects: session.effects,
    session,
    send,
    decideAs,
    seatUser,
  };
}

function playToEnd(session: ReturnType<typeof game>, humanCount: number): void {
  const { gameSequence } = session.state;
  const round = 1;
  const system = (command: DrawbluffCommand) =>
    session.session.sendAs(command, session.session.systemContext(command.type));
  const sendSeat = (seat: number, command: DrawbluffCommand) =>
    session.send(
      command,
      seat < humanCount ? session.seatUser(seat) : 'host',
      seat < humanCount ? null : seat,
    );
  system({
    type: 'drawbluff.words.dealt',
    gameSequence,
    round,
    prompts: Array.from({ length: 12 }, (_, index) => `画题${index}`),
  });
  for (let seat = 0; seat < 4; seat += 1) {
    sendSeat(seat, {
      type: 'drawbluff.word.choose',
      gameSequence,
      round,
      word: `画题${seat * 3}`,
    });
  }
  for (let seat = 0; seat < 4; seat += 1)
    sendSeat(seat, { type: 'drawbluff.drawing.ready.set', gameSequence, round, isReady: true });
  settleCountdown(session);
  for (let seat = 0; seat < 4; seat += 1) {
    sendSeat(seat, { type: 'drawbluff.drawing.reserve', gameSequence, round });
    const reservation = session.state.match?.artworks.find(
      (item) => item.artistSeat === seat,
    )?.reservation;
    if (reservation === undefined || reservation === null) throw new Error('Missing reservation');
    system({
      type: 'drawbluff.drawing.committed',
      gameSequence,
      round,
      seat,
      media: {
        entryId: reservation.entryId,
        objectKey: `key-${seat}`,
        byteLength: 1,
        sha256: 'a'.repeat(64),
      },
    });
  }
  for (let pictureIndex = 0; pictureIndex < 4; pictureIndex += 1) {
    for (let seat = 0; seat < 4; seat += 1) {
      if (seat !== pictureIndex)
        sendSeat(seat, {
          type: 'drawbluff.answer.ready.set',
          gameSequence,
          round,
          pictureIndex,
          isReady: true,
          text: `假答案${seat}`,
        });
    }
    settleCountdown(session);
    const truth = session.state.match?.choices.find((item) => item.authorSeat === null);
    if (truth === undefined) throw new Error('Missing true answer');
    for (let seat = 0; seat < 4; seat += 1) {
      if (seat !== pictureIndex)
        sendSeat(seat, {
          type: 'drawbluff.vote.submit',
          gameSequence,
          round,
          pictureIndex,
          optionId: truth.id,
        });
    }
    settleCountdown(session);
    session.send({ type: 'drawbluff.picture.advance', gameSequence, round, pictureIndex });
  }
}

/** Delivers the scheduled settle the last 完成 or vote armed, as the Worker does at its deadline. */
function settleCountdown(session: ReturnType<typeof game>): void {
  const deadlineAt = session.state.match?.deadlineAt ?? null;
  if (deadlineAt === null) throw new Error('Expected an armed settle countdown');
  session.session.setNow(deadlineAt);
  session.session.sendAs(
    { type: 'drawbluff.phase.settleExpired' },
    session.session.systemContext(`settle-${deadlineAt}`),
  );
}

describe('Drawbluff vote settle countdown', () => {
  it('arms one settle once all have voted and keeps votes changeable until it expires', () => {
    const { session, choiceBy, vote } = drawbluffVotingSession();
    const truth = choiceBy(null);
    const fake = choiceBy(2);
    // The drawing and writing countdowns already settled; count only the vote's.
    const before = session.effects.length;
    const settles = () =>
      session.effects.slice(before).filter((effect) => effect.type === 'drawbluff.settle.due');

    session.send(vote(fake), 'u1');
    session.send(vote(truth), 'u1');
    session.send(vote(fake), 'u3');
    expect(settles()).toHaveLength(0);

    session.setNow(50_000);
    session.send(vote(truth), 'u2');
    const deadlineAt = 50_000 + SETTLE_COUNTDOWN_MS;
    expect(session.state.match?.stage).toBe('voting');
    expect(session.state.match?.deadlineAt).toBe(deadlineAt);
    expect(settles()).toEqual([
      {
        type: 'drawbluff.settle.due',
        payload: { gameSequence: session.state.gameSequence, round: 1, deadlineAt },
      },
    ]);

    // Changing a vote while the countdown runs neither moves the deadline nor emits again.
    session.setNow(52_000);
    session.send(vote(fake), 'u1');
    session.send(vote(truth), 'u3');
    session.setNow(54_000);
    session.send(vote(truth), 'u1');
    expect(session.state.match?.deadlineAt).toBe(deadlineAt);
    expect(settles()).toHaveLength(1);

    // At the deadline a change rejects, even before the settle arrives.
    session.setNow(deadlineAt);
    session.expectReject(vote(fake), DRAWBLUFF_REASONS.deadline, 'u3');
    session.sendAs({ type: 'drawbluff.phase.settleExpired' }, session.systemContext('settle'));
    expect(session.state.match?.stage).toBe('reveal');
    expect(session.state.match?.votes).toEqual([
      { seat: 1, optionId: truth },
      { seat: 3, optionId: truth },
      { seat: 2, optionId: truth },
    ]);
    expect(settles()).toHaveLength(1);
    expect(
      session.decideAs({ type: 'drawbluff.phase.settleExpired' }, session.systemContext('late')),
    ).toEqual({ kind: 'reject', reason: DRAWBLUFF_REASONS.phase });
  });
});

describe('Drawbluff drawing and writing settle countdowns', () => {
  function drawingSession() {
    const session = game({ numberOfPlayers: 4 });
    session.send({ type: 'drawbluff.game.begin' });
    const { gameSequence } = session.state;
    session.session.sendAs(
      {
        type: 'drawbluff.words.dealt',
        gameSequence,
        round: 1,
        prompts: Array.from({ length: 12 }, (_, index) => `画题${index}`),
      },
      session.session.systemContext('words'),
    );
    for (let seat = 0; seat < 4; seat += 1)
      session.send(
        { type: 'drawbluff.word.choose', gameSequence, round: 1, word: `画题${seat * 3}` },
        session.seatUser(seat),
      );
    const ready = (isReady: boolean): DrawbluffCommand => ({
      type: 'drawbluff.drawing.ready.set',
      gameSequence,
      round: 1,
      isReady,
    });
    const settles = () =>
      session.effects.filter((effect) => effect.type === 'drawbluff.settle.due');
    return { session, gameSequence, ready, settles };
  }

  it('keeps drawing untimed and collects only five seconds after every artist is done', () => {
    const { session, gameSequence, ready, settles } = drawingSession();
    expect(session.state.match?.stage).toBe('drawing');
    expect(session.state.match?.deadlineAt).toBeNull();
    // The canvas stays on the device: no upload before the countdown expires.
    session.session.expectReject(
      { type: 'drawbluff.drawing.reserve', gameSequence, round: 1 },
      'drawbluff_phase_invalid',
      'host',
    );
    session.session.setNow(1_000_000);
    for (const seat of [0, 1, 2]) session.send(ready(true), session.seatUser(seat));
    expect(settles()).toHaveLength(0);
    // However long they draw, nothing closes the stage before everyone is done.
    expect(
      session.session.decideAs(
        { type: 'drawbluff.phase.settleExpired' },
        session.session.systemContext('early'),
      ),
    ).toEqual({ kind: 'reject', reason: DRAWBLUFF_REASONS.deadline });

    session.send(ready(true), 'u3');
    const deadlineAt = 1_000_000 + SETTLE_COUNTDOWN_MS;
    expect(session.state.match?.deadlineAt).toBe(deadlineAt);
    expect(settles()).toEqual([
      {
        type: 'drawbluff.settle.due',
        payload: { gameSequence, round: 1, deadlineAt },
      },
    ]);

    // 继续编辑 cancels the countdown; its stale settle is superseded.
    session.session.setNow(deadlineAt - 1000);
    session.send(ready(false), 'u2');
    expect(session.state.match?.deadlineAt).toBeNull();
    session.session.setNow(deadlineAt);
    expect(
      session.session.decideAs(
        { type: 'drawbluff.phase.settleExpired' },
        session.session.systemContext('stale'),
      ),
    ).toEqual({ kind: 'reject', reason: DRAWBLUFF_REASONS.deadline });
    expect(session.state.match?.stage).toBe('drawing');

    // Done again re-arms a fresh countdown, which alone starts collecting.
    session.send(ready(true), 'u2');
    const rearmed = deadlineAt + SETTLE_COUNTDOWN_MS;
    expect(session.state.match?.deadlineAt).toBe(rearmed);
    expect(settles()).toHaveLength(2);
    // After the deadline 继续编辑 is refused: the stage settles on what was done.
    session.session.setNow(rearmed);
    session.session.expectReject(ready(false), DRAWBLUFF_REASONS.deadline, 'u1');
    settleCountdown(session);
    expect(session.state.match?.stage).toBe('collecting');
    session.send({ type: 'drawbluff.drawing.reserve', gameSequence, round: 1 }, 'u1');
  });

  it('checks fake answers on 完成 and shuffles them in only after the countdown', () => {
    const session = game({ numberOfPlayers: 4 });
    playToWriting(session);
    const { gameSequence } = session.state;
    const answer = (text: string | null): DrawbluffCommand =>
      text === null
        ? {
            type: 'drawbluff.answer.ready.set',
            gameSequence,
            round: 1,
            pictureIndex: 0,
            isReady: false,
          }
        : {
            type: 'drawbluff.answer.ready.set',
            gameSequence,
            round: 1,
            pictureIndex: 0,
            isReady: true,
            text,
          };
    session.send(answer('兔'), 'u1');
    // The later of two equal answers is refused when it is marked done.
    session.session.expectReject(answer('兔'), 'drawbluff_answer_duplicate', 'u2');
    session.session.expectReject(answer('画题0'), 'drawbluff_answer_duplicate', 'u2');
    session.send(answer('猪'), 'u2');
    session.session.setNow(2_000_000);
    session.send(answer('马'), 'u3');
    const deadlineAt = 2_000_000 + SETTLE_COUNTDOWN_MS;
    expect(session.state.match?.deadlineAt).toBe(deadlineAt);
    expect(session.state.match?.stage).toBe('writing');
    // 继续编辑 withdraws an answer and cancels the countdown; changing it re-arms.
    session.send(answer(null), 'u3');
    expect(session.state.match?.deadlineAt).toBeNull();
    session.send(answer('牛'), 'u3');
    expect(session.state.match?.deadlineAt).toBe(deadlineAt);
    settleCountdown(session);
    expect(session.state.match?.stage).toBe('voting');
    expect(session.state.match?.choices.map((choice) => choice.text).sort()).toEqual(
      ['兔', '牛', '猪', '画题0'].sort(),
    );
  });
});

/** Plays words and drawings of a 4-human game up to the first picture's writing stage. */
function playToWriting(session: ReturnType<typeof game>): void {
  session.send({ type: 'drawbluff.game.begin' });
  const { gameSequence } = session.state;
  const round = 1;
  const system = (command: DrawbluffCommand) =>
    session.session.sendAs(command, session.session.systemContext(command.type));
  system({
    type: 'drawbluff.words.dealt',
    gameSequence,
    round,
    prompts: Array.from({ length: 12 }, (_, index) => `画题${index}`),
  });
  for (let seat = 0; seat < 4; seat += 1)
    session.send(
      { type: 'drawbluff.word.choose', gameSequence, round, word: `画题${seat * 3}` },
      session.seatUser(seat),
    );
  for (let seat = 0; seat < 4; seat += 1)
    session.send(
      { type: 'drawbluff.drawing.ready.set', gameSequence, round, isReady: true },
      session.seatUser(seat),
    );
  settleCountdown(session);
  for (let seat = 0; seat < 4; seat += 1) {
    session.send(
      { type: 'drawbluff.drawing.reserve', gameSequence, round },
      session.seatUser(seat),
    );
    const reservation = session.state.match?.artworks.find(
      (item) => item.artistSeat === seat,
    )?.reservation;
    if (reservation == null) throw new Error('Missing reservation');
    system({
      type: 'drawbluff.drawing.committed',
      gameSequence,
      round,
      seat,
      media: {
        entryId: reservation.entryId,
        objectKey: `key-${seat}`,
        byteLength: 1,
        sha256: 'a'.repeat(64),
      },
    });
  }
}

describe('Drawbluff restart', () => {
  it('resets to preparation only for the host and the intended game and phase', () => {
    const session = game({ numberOfPlayers: 4 }, 2);
    session.send({ type: 'drawbluff.game.begin' });
    const before = session.state;
    const command = {
      type: 'drawbluff.game.restart',
      gameSequence: before.gameSequence,
      wasEnded: false,
    } as const;
    session.session.expectReject(command, DRAWBLUFF_REASONS.notHostRestart, 'u1');
    session.session.expectReject(command, REASON_CONTROLLED_SEAT_NOT_ALLOWED, 'host', 2);
    session.session.expectReject(
      { ...command, gameSequence: before.gameSequence + 1 },
      DRAWBLUFF_REASONS.phase,
    );
    session.session.expectReject({ ...command, wasEnded: true }, DRAWBLUFF_REASONS.phase);
    const effectsBefore = session.effects.length;
    session.send(command);
    expect(session.state.phase).toEqual({ kind: 'lobby' });
    expect(session.state.roster).toEqual(before.roster);
    expect(session.state.config).toEqual(before.config);
    expect(session.state.gameSequence).toBe(before.gameSequence);
    expect(session.state.xpSettled).toBe(false);
    expect(session.effects).toHaveLength(effectsBefore);
    session.session.expectReject(command, DRAWBLUFF_REASONS.phase);
  });

  it('returns an ended game to preparation without another settlement', () => {
    const session = game({ numberOfPlayers: 4 }, 4);
    session.send({ type: 'drawbluff.game.begin' });
    playToEnd(session, 4);
    const ended = session.state;
    const decision = drawbluffEngine.decide(
      ended,
      { type: 'drawbluff.game.restart', gameSequence: ended.gameSequence, wasEnded: true },
      session.session.context('host'),
    );
    expect(decision.kind).toBe('commit');
    if (decision.kind !== 'commit') throw new Error(decision.reason);
    expect(decision.effects).toEqual([]);
    const reset = decision.events.reduce(drawbluffEngine.evolve, ended);
    expect(reset.phase).toEqual({ kind: 'lobby' });
    expect(reset.roster).toEqual(ended.roster);
    expect(reset.config).toEqual(ended.config);
  });
});

describe('Drawbluff completion statistics eligibility', () => {
  it('emits ordered v2 facts at the exact human threshold and never settles twice', () => {
    const session = game({ numberOfPlayers: 4 }, 4);
    session.send({ type: 'drawbluff.game.begin' });
    playToEnd(session, 4);
    const effect = session.effects.find((entry) => entry.type === 'drawbluff.game.completed');
    expect(effect?.payload).toMatchObject({
      completionVersion: 2,
      participantUserIds: ['host', 'u1', 'u2', 'u3'],
      history: {
        players: [0, 1, 2, 3].map((seat) => ({
          seat,
          outcome: null,
          details: { correctGuesses: 3, fooledPlayers: 0, votesCast: 3 },
        })),
      },
      stats: ['host', 'u1', 'u2', 'u3'].map((userId) => ({
        userId,
        gamesPlayed: 1,
        correctGuesses: 3,
        votesCast: 3,
        fooledPlayers: 0,
        drawingGuesses: 3,
        flowersReceived: 0,
        eggsReceived: 0,
        tomatoesReceived: 0,
      })),
    });
    expect(endDrawbluffGame(session.state, session.session.context('host')).kind).toBe('reject');
  });

  it('does not settle a bot-filled game below the human threshold', () => {
    const session = game({ numberOfPlayers: 4 }, 3);
    session.send({ type: 'drawbluff.game.begin' });
    playToEnd(session, 3);
    expect(session.effects.some((effect) => effect.type === 'drawbluff.game.completed')).toBe(
      false,
    );
    expect(session.state.phase.kind).toBe('ended');
  });

  it('does not settle a game that has not reached its terminal seam', () => {
    const session = game({ numberOfPlayers: 4 }, 4);
    expect(endDrawbluffGame(session.state, session.session.context('host')).kind).toBe('reject');
    expect(session.effects.some((effect) => effect.type === 'drawbluff.game.completed')).toBe(
      false,
    );
  });
});
describe('Drawbluff lobby and seating', () => {
  it('creates an empty lobby and rejects an invalid config', () => {
    const session = game({ numberOfPlayers: 4 });
    expect(session.state.phase).toEqual({ kind: 'lobby' });
    expect(() =>
      drawbluffEngine.createInitialState(
        { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers: 3 },
        { roomCode: '1234', hostUserId: 'host', nowMs: 0, commandId: 'create' },
      ),
    ).toThrow(DRAWBLUFF_REASONS.config);
  });

  it('rejects starting before every seat is filled', () => {
    const session = game({ numberOfPlayers: 4 }, 3, false);
    const decision = session.decideAs({ type: 'drawbluff.game.begin' });
    expect(decision.kind).toBe('reject');
    if (decision.kind === 'reject') expect(decision.reason).toBe(DRAWBLUFF_REASONS.full);
  });

  it('rejects config updates that strand occupied seats', () => {
    const session = game({ numberOfPlayers: 6 }, 5);
    const decision = session.decideAs({
      type: 'drawbluff.config.update',
      config: { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers: 4 },
    });
    expect(decision.kind).toBe('reject');
    if (decision.kind === 'reject') expect(decision.reason).toBe(DRAWBLUFF_REASONS.occupied);
  });
});

describe('Drawbluff gameplay seam', () => {
  it('exposes an exhausted inventory instead of waiting indefinitely', () => {
    const session = game({ numberOfPlayers: 4 }, 4);
    session.send({ type: 'drawbluff.game.begin' });
    session.session.sendAs(
      {
        type: 'drawbluff.words.failed',
        gameSequence: session.state.gameSequence,
        round: 1,
        reason: 'inventory',
      },
      session.session.systemContext('words-failed'),
    );
    expect(session.state.match?.stage).toBe('wordError');
    expect(parseDrawbluffState(session.state).match?.stage).toBe('wordError');
  });

  it('records only a valid selected word for the table and authorizes bot takeover', () => {
    const session = game({ numberOfPlayers: 4 }, 2);
    session.send({ type: 'drawbluff.game.begin' });
    const gameSequence = session.state.gameSequence;
    session.session.sendAs(
      {
        type: 'drawbluff.words.dealt',
        gameSequence,
        round: 1,
        prompts: Array.from({ length: 12 }, (_, index) => `题${index}`),
      },
      session.session.systemContext('words'),
    );
    const choose = { type: 'drawbluff.word.choose', gameSequence, round: 1, word: '题6' } as const;
    session.session.expectReject(choose, REASON_NOT_HOST, 'u1', 2);
    session.send(choose, 'host', 2);
    const recorded = session.effects.filter(
      (effect) => effect.type === 'drawbluff.word.recordSeen',
    );
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      payload: { word: '题6', participantUserIds: ['host', 'u1'] },
    });
    session.session.expectReject(choose, DRAWBLUFF_REASONS.alreadySubmitted, 'host', 2);
  });

  it('rejects actions before words are dealt', () => {
    const session = game({ numberOfPlayers: 4 }, 4);
    session.send({ type: 'drawbluff.game.begin' });
    const decision = session.decideAs({
      type: 'drawbluff.drawing.reserve',
      gameSequence: session.state.gameSequence,
      round: 1,
    });
    expect(decision.kind).toBe('reject');
    if (decision.kind === 'reject') expect(decision.reason).toBe(DRAWBLUFF_REASONS.phase);
  });

  it('ends through the terminal seam with exactly one completion effect', () => {
    const session = game({ numberOfPlayers: 4 }, 4);
    session.send({ type: 'drawbluff.game.begin' });
    playToEnd(session, 4);
    const completions = session.effects.filter(
      (entry) => entry.type === 'drawbluff.game.completed',
    );
    expect(completions).toHaveLength(1);
    const completion = completions[0];
    if (completion?.type === 'drawbluff.game.completed') {
      expect(completion.payload.participantUserIds).toEqual(['host', 'u1', 'u2', 'u3']);
    }
    expect(session.state.phase.kind).toBe('ended');
    expect(session.state.xpSettled).toBe(true);
  });
});
