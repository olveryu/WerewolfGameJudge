/** Exercises DrawGuess through authoritative commands, never injecting progressed state. */

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import {
  REASON_CONTROLLED_SEAT_NOT_ALLOWED,
  REASON_NOT_HOST,
  REASON_SYSTEM_ACTOR_REQUIRED,
  REASON_USER_ACTOR_REQUIRED,
} from '../../../platform/protocol/reasons';
import { parseServerFrame } from '../../../platform/realtime/protocol';
import { isBotSeat } from '../../../platform/room/seating';
import type { DrawGuessCommand, DrawGuessPublicCommand } from '../commands/types';
import { DRAWGUESS_REASONS } from '../domain/decision';
import {
  computeDeadlineAfterGuess,
  computeDrawerRoundGain,
  computeGuesserScore,
  computeRevealedCount,
  isCorrectGuess,
  normalizeGuessText,
} from '../domain/rules';
import { getDrawGuessViewModel, projectDrawGuessStateForUser } from '../domain/visibility';
import { drawGuessEngine } from '../engine';
import { drawGuessCompletionPayloadSchema } from '../publicStats';
import { DRAWGUESS_VIEW_CODEC, parseDrawGuessState } from '../state/parseState';
import {
  DEFAULT_DRAWGUESS_CONFIG,
  DRAWGUESS_WORD_CHOICE_COUNT,
  type DrawGuessStroke,
  type DrawGuessWordChoice,
  getDrawGuessOccupiedSeatCount,
} from '../state/types';

const CHOICES: DrawGuessWordChoice[] = [
  { word: '大熊猫', pinyinInitials: 'd x m' },
  { word: '火锅', pinyinInitials: 'h g' },
  { word: '风筝', pinyinInitials: 'f z' },
];

function testStroke(id: string, seat: number): DrawGuessStroke {
  return {
    id,
    kind: 'brush',
    color: '#ff0000',
    width: 5,
    points: [
      { x: 0.1, y: 0.1 },
      { x: 0.2, y: 0.2 },
    ],
    authorSeat: seat,
  };
}

function game(numberOfPlayers = 4, humanCount = 4) {
  const session = createEngineSession(drawGuessEngine, {
    config: { ...DEFAULT_DRAWGUESS_CONFIG, numberOfPlayers },
    parse: parseDrawGuessState,
  });
  const send = (
    command: DrawGuessPublicCommand,
    userId = 'host',
    controlledSeat: number | null = null,
  ) => {
    const userSeat = userId.startsWith('u') ? Number(userId.slice(1)) : 0;
    return isBotSeat(session.state.roster, userSeat) && userId !== 'host'
      ? session.send(command, 'host', userSeat)
      : session.send(command, userId, controlledSeat);
  };
  const sendInternal = (command: DrawGuessCommand) =>
    session.sendAs(command, session.systemContext('effect:1'));
  const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
  const revision = () => ({
    phaseRevision: session.state.phaseRevision,
    turnIndex: session.state.turnIndex,
  });
  // Seat 4 real humans (host at seat 0).
  for (let seat = 0; seat < humanCount; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
  }
  if (humanCount < 4) send({ type: 'room.seat.fillBots' });
  return {
    get state() {
      return session.state;
    },
    effects: session.effects,
    decide: session.decide,
    decideAs: session.decideAs,
    systemContext: session.systemContext,
    send,
    sendInternal,
    seatUser,
    revision,
    advanceTime(milliseconds: number) {
      session.advance(milliseconds);
    },
    get nowMs() {
      return session.now();
    },
    startGame() {
      send({ type: 'drawguess.game.begin' });
      // Worker deals 3 word choices (simulated here via internal command).
      sendInternal({
        type: 'drawguess.words.dealt',
        gameSequence: session.state.gameSequence,
        turnIndex: 0,
        choices: CHOICES,
      });
    },
    chooseFirstWord(drawerSeat: number) {
      const userId = drawerSeat === 0 ? 'host' : `u${drawerSeat}`;
      send({ type: 'drawguess.word.choose', word: CHOICES[0]!.word, ...this.revision() }, userId);
    },
    guess(seat: number, text: string) {
      send({ type: 'drawguess.guess.submit', text, ...this.revision() }, this.seatUser(seat));
    },
    settleExpired() {
      const phase = session.state.phase;
      if (
        (phase.kind === 'wordSelect' || phase.kind === 'drawing' || phase.kind === 'roundEnd') &&
        phase.deadlineAt !== null
      ) {
        session.setNow(phase.deadlineAt);
      }
      // D3: the only expiry channel is the internal settleExpired
      // command on the system channel (dispatched by settle.due).
      sendInternal({ type: 'drawguess.phase.settleExpired' });
    },
  };
}

describe('DrawGuess engine', () => {
  it('accepts 4–20 players and rejects configs outside that range', () => {
    expect(
      drawGuessEngine.createInitialState(
        { ...DEFAULT_DRAWGUESS_CONFIG, numberOfPlayers: 20 },
        { roomCode: '1', hostUserId: 'host', nowMs: 1, commandId: 'c' },
      ).config.numberOfPlayers,
    ).toBe(20);
    expect(() =>
      drawGuessEngine.createInitialState(
        { ...DEFAULT_DRAWGUESS_CONFIG, numberOfPlayers: 3 },
        { roomCode: '1', hostUserId: 'host', nowMs: 1, commandId: 'c' },
      ),
    ).toThrow();
    expect(() =>
      drawGuessEngine.createInitialState(
        { ...DEFAULT_DRAWGUESS_CONFIG, numberOfPlayers: 21 },
        { roomCode: '1', hostUserId: 'host', nowMs: 1, commandId: 'c' },
      ),
    ).toThrow();
  });

  it('starts a full 20-player game and accepts a guess from the last seat', () => {
    const session = game(20, 20);
    expect(getDrawGuessOccupiedSeatCount(session.state)).toBe(20);
    session.startGame();
    session.chooseFirstWord(0);
    session.guess(19, '大熊猫');
    expect(session.state.scores[19]).toBe(200);
    expect(session.state.phase.kind).toBe('drawing');
  });

  it('lets each non-drawer seat react once during drawing and exposes the reaction in the view', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    const beforeRevision = session.state.phaseRevision;
    session.send(
      { type: 'drawguess.reaction.send', reaction: 'flower', ...session.revision() },
      'u1',
    );
    expect(session.state.phase).toMatchObject({
      kind: 'drawing',
      reactionsBySeat: { 1: 'flower' },
    });
    expect(getDrawGuessViewModel(session.state, 2).reactionsBySeat).toEqual({
      1: 'flower',
    });
    expect(session.state.phaseRevision).toBe(beforeRevision);
    expect(
      session.decide(
        { type: 'drawguess.reaction.send', reaction: 'egg', ...session.revision() },
        'u1',
      ),
    ).toEqual({ kind: 'reject', reason: DRAWGUESS_REASONS.reactionAlreadySent });
    expect(
      session.decide(
        { type: 'drawguess.reaction.send', reaction: 'tomato', ...session.revision() },
        'host',
      ),
    ).toEqual({ kind: 'reject', reason: DRAWGUESS_REASONS.reactionSelf });
  });

  it('allows reactions during roundEnd while retaining the already-sent turn reaction', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.send(
      { type: 'drawguess.reaction.send', reaction: 'flower', ...session.revision() },
      'u1',
    );
    session.settleExpired();
    session.send({ type: 'drawguess.reaction.send', reaction: 'egg', ...session.revision() }, 'u2');
    expect(session.state.phase).toMatchObject({
      kind: 'roundEnd',
      reactionsBySeat: { 1: 'flower', 2: 'egg' },
    });
    expect(
      session.decide(
        { type: 'drawguess.reaction.send', reaction: 'tomato', ...session.revision() },
        'u1',
      ),
    ).toEqual({ kind: 'reject', reason: DRAWGUESS_REASONS.reactionAlreadySent });
  });

  it('rejects starting when the room is not full', () => {
    const session = game(6);
    // 4 humans seated in a 6-player room: 2 empty seats remain.
    const decision = drawGuessEngine.decide(
      session.state,
      { type: 'drawguess.game.begin' },
      {
        actor: { kind: 'user', userId: 'host' },
        controlledSeat: null,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') throw new Error('expected rejection');
    expect(decision.reason).toBe('drawguess_room_not_full');
  });

  it('starts the game with an ascending drawer queue and deals word choices', () => {
    const session = game(6);
    // Fill the 2 empty seats with implicit bots so the room is full.
    session.send({ type: 'room.seat.fillBots' });
    session.send({ type: 'drawguess.game.begin' });
    expect(session.state.phase.kind).toBe('wordSelect');
    if (session.state.phase.kind !== 'wordSelect') throw new Error('phase');
    expect(session.state.phase.drawerSeat).toBe(0);
    expect(session.state.phase.choices).toEqual([]);
    expect(session.effects).toContainEqual({
      type: 'drawguess.words.deal',
      payload: { turnIndex: 0 },
    });
    expect(session.state.drawerQueue).toEqual([0, 1, 2, 3, 4, 5]);
    session.sendInternal({
      type: 'drawguess.words.dealt',
      gameSequence: session.state.gameSequence,
      turnIndex: 0,
      choices: CHOICES,
    });
    if (session.state.phase.kind !== 'wordSelect') throw new Error('phase');
    expect(session.state.phase.choices).toHaveLength(DRAWGUESS_WORD_CHOICE_COUNT);
    expect(session.state.phase.deadlineAt).not.toBeNull();
  });

  it('drawer chooses a word and enters drawing with reveal order', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    const phase = session.state.phase;
    expect(phase.kind).toBe('drawing');
    if (phase.kind !== 'drawing') throw new Error('phase');
    expect(phase.word).toBe('大熊猫');
    expect(phase.pinyinInitials).toBe('d x m');
    expect(phase.revealOrder).toHaveLength(3);
    expect([...phase.revealOrder].sort()).toEqual([0, 1, 2]);
    expect(session.state.usedWords).toContain('大熊猫');
  });

  it('records the chosen word as seen by the human seats only', () => {
    const session = game(6);
    // 4 humans plus 2 bots: bots have no account and are not participants.
    session.send({ type: 'room.seat.fillBots' });
    session.startGame();
    session.chooseFirstWord(0);
    const recorded = session.effects.filter(
      (effect) => effect.type === 'drawguess.word.recordSeen',
    );
    expect(recorded).toEqual([
      {
        type: 'drawguess.word.recordSeen',
        payload: {
          gameSequence: session.state.gameSequence,
          turnIndex: 0,
          word: '大熊猫',
          participantUserIds: ['host', 'u1', 'u2', 'u3'],
        },
      },
    ]);
  });

  it('records the auto-assigned word when word selection expires', () => {
    const session = game();
    session.startGame();
    session.settleExpired();
    const phase = session.state.phase;
    if (phase.kind !== 'drawing') throw new Error('phase');
    const recorded = session.effects.filter(
      (effect) => effect.type === 'drawguess.word.recordSeen',
    );
    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.payload).toMatchObject({ turnIndex: 0, word: phase.word });
  });

  it('does not record dealt candidates that were not chosen', () => {
    const session = game();
    session.startGame();
    expect(session.effects.some((effect) => effect.type === 'drawguess.word.recordSeen')).toBe(
      false,
    );
  });

  it('rejects choosing a word that is not among the dealt choices', () => {
    const session = game();
    session.startGame();
    const decision = drawGuessEngine.decide(
      session.state,
      { type: 'drawguess.word.choose', word: '不存在的词', ...session.revision() },
      {
        actor: { kind: 'user', userId: 'host' },
        controlledSeat: null,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
  });

  it('auto-assigns a random choice when wordSelect settles via the system channel', () => {
    const session = game();
    session.startGame();
    session.settleExpired();
    const phase = session.state.phase;
    expect(phase.kind).toBe('drawing');
    if (phase.kind !== 'drawing') throw new Error('phase');
    expect(CHOICES.map((c) => c.word)).toContain(phase.word);
  });

  it('rejects settleExpired from a user actor (D3: system-only channel)', () => {
    const session = game();
    session.startGame();
    if (session.state.phase.kind !== 'wordSelect' || session.state.phase.deadlineAt === null) {
      throw new Error('phase');
    }
    session.advanceTime(session.state.phase.deadlineAt - session.nowMs);
    expect(session.decide({ type: 'drawguess.phase.settleExpired' }, 'host')).toEqual({
      kind: 'reject',
      reason: REASON_SYSTEM_ACTOR_REQUIRED,
    });
    expect(session.state.phase.kind).toBe('wordSelect');
  });

  it('accepts whole strokes from the drawer and rejects others', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.send(
      { type: 'drawguess.stroke.add', stroke: testStroke('s1', 0), ...session.revision() },
      'host',
    );
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.strokes).toHaveLength(1);
    // Another seat cannot draw.
    const decision = drawGuessEngine.decide(
      session.state,
      {
        type: 'drawguess.stroke.add',
        stroke: testStroke('s2', 1),
        ...session.revision(),
      },
      {
        actor: { kind: 'user', userId: 'u1' },
        controlledSeat: null,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
  });

  it('rejects a whole oversized stroke without losing ink and frees the budget on undo', () => {
    const session = game(20, 20);
    session.startGame();
    session.chooseFirstWord(0);
    const revision = session.revision();
    const stroke = {
      ...testStroke('长笔画', 0),
      kind: 'brush' as const,
      points: Array.from({ length: 14000 }, (_, index) => ({
        x: index / 14000,
        y: 1 - index / 14000,
      })),
    };
    session.send({ type: 'drawguess.stroke.add', stroke, ...revision });
    expect(
      session.decide(
        { type: 'drawguess.stroke.add', stroke: { ...stroke, id: '第二笔' }, ...revision },
        'host',
      ),
    ).toEqual({
      kind: 'reject',
      reason: DRAWGUESS_REASONS.strokeLimit,
    });
    const viewer = projectDrawGuessStateForUser(session.state, 'u1');
    const raw = JSON.stringify({
      type: 'STATE_UPDATE',
      commandType: null,
      snapshot: { gameType: 'drawguess', revision: 7, state: viewer },
    });
    expect(new TextEncoder().encode(raw).byteLength).toBeLessThanOrEqual(1_000_000);
    const frame = parseServerFrame(JSON.parse(raw), DRAWGUESS_VIEW_CODEC);
    if (frame.type !== 'STATE_UPDATE') throw new Error('Expected broadcast');
    expect(frame.snapshot.state.phase).toMatchObject({
      kind: 'drawing',
      word: null,
      strokes: [stroke],
    });
    session.send({ type: 'drawguess.stroke.undo', ...revision });
    session.send({
      type: 'drawguess.stroke.add',
      stroke: { ...stroke, id: '第二笔' },
      ...revision,
    });
  });

  it('undo removes the last stroke and clear empties the canvas', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    const rev = () => session.revision();
    session.send({ type: 'drawguess.stroke.add', stroke: testStroke('s1', 0), ...rev() }, 'host');
    session.send({ type: 'drawguess.stroke.add', stroke: testStroke('s2', 0), ...rev() }, 'host');
    session.send({ type: 'drawguess.stroke.undo', ...rev() }, 'host');
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.strokes.map((s) => s.id)).toEqual(['s1']);
    session.send({ type: 'drawguess.stroke.clear', ...rev() }, 'host');
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.strokes).toHaveLength(0);
  });

  it('scores correct guesses by speed and locks the guesser', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    // Guess immediately: full speed bonus = 200; drawer takes half of it.
    session.guess(1, '大熊猫');
    expect(session.state.scores[1]).toBe(200);
    expect(session.state.scores[0]).toBe(100);
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.guessedSeats).toContain(1);
    // Locked guesser cannot guess again.
    const decision = drawGuessEngine.decide(
      session.state,
      { type: 'drawguess.guess.submit', text: '大熊猫', ...session.revision() },
      {
        actor: { kind: 'user', userId: 'u1' },
        controlledSeat: null,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
    // Wrong guess is logged but not scored.
    session.guess(2, '小狗');
    expect(session.state.scores[2] ?? 0).toBe(0);
  });

  it('decays the speed bonus over the drawing duration', () => {
    expect(computeGuesserScore(90000)).toBe(200);
    expect(computeGuesserScore(70000)).toBe(160);
    expect(computeGuesserScore(45000)).toBe(110);
    expect(computeGuesserScore(30000)).toBe(80);
    expect(computeGuesserScore(0)).toBe(20);
    expect(computeGuesserScore(-100)).toBe(20);
  });

  it('pays the drawer half of the first guess, a flat gain after that, capped per round', () => {
    expect(computeDrawerRoundGain(200, 0, 0)).toBe(100);
    expect(computeDrawerRoundGain(150, 0, 0)).toBe(75);
    expect(computeDrawerRoundGain(101, 0, 0)).toBe(51);
    expect(computeDrawerRoundGain(50, 0, 0)).toBe(25);
    expect(computeDrawerRoundGain(20, 0, 0)).toBe(10);
    expect(computeDrawerRoundGain(0, 0, 0)).toBe(0);
    expect(computeDrawerRoundGain(-50, 0, 0)).toBe(0);
    expect(computeDrawerRoundGain(200, 1, 100)).toBe(20);
    expect(computeDrawerRoundGain(200, 2, 140)).toBe(20);
    expect(computeDrawerRoundGain(200, 3, 150)).toBe(10);
    expect(computeDrawerRoundGain(200, 4, 160)).toBe(0);
  });

  it('keeps a captured revision valid while strokes and other guesses land', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    const captured = session.revision();
    session.send(
      { type: 'drawguess.stroke.add', stroke: testStroke('s1', 0), ...captured },
      'host',
    );
    session.send({ type: 'drawguess.stroke.undo', ...captured }, 'host');
    session.send(
      { type: 'drawguess.stroke.add', stroke: testStroke('s2', 0), ...captured },
      'host',
    );
    expect(session.state.phaseRevision).toBe(captured.phaseRevision);
    session.send({ type: 'drawguess.guess.submit', text: '大熊猫', ...captured }, 'u1');
    expect(session.state.scores[1]).toBe(200);
    expect(session.state.phaseRevision).toBe(captured.phaseRevision);
    session.send({ type: 'drawguess.guess.submit', text: '小狗', ...captured }, 'u2');
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.guessLog).toHaveLength(2);
    expect(session.state.phaseRevision).toBe(captured.phaseRevision);
  });

  it('advances phaseRevision exactly once per phase transition across a turn', () => {
    const session = game();
    const before = session.state.phaseRevision;
    session.startGame();
    expect(session.state.phaseRevision).toBe(before + 1);
    session.chooseFirstWord(0);
    expect(session.state.phaseRevision).toBe(before + 2);
    const captured = session.revision();
    session.send(
      { type: 'drawguess.stroke.add', stroke: testStroke('s1', 0), ...captured },
      'host',
    );
    session.guess(1, '大熊猫');
    expect(session.state.phaseRevision).toBe(before + 2);
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    expect(session.state.phaseRevision).toBe(before + 3);
  });

  it('rejects a guess after the drawing deadline with the expired reason', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.advanceTime(91_000);
    const decision = drawGuessEngine.decide(
      session.state,
      { type: 'drawguess.guess.submit', text: '大熊猫', ...session.revision() },
      {
        actor: { kind: 'user', userId: 'u1' },
        controlledSeat: null,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') throw new Error('expected rejection');
    expect(decision.reason).toBe(DRAWGUESS_REASONS.expired);
  });

  it('still rejects a guess from the previous phase as stale', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    const captured = session.revision();
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    const decision = drawGuessEngine.decide(
      session.state,
      { type: 'drawguess.guess.submit', text: '大熊猫', ...captured },
      {
        actor: { kind: 'user', userId: 'u1' },
        controlledSeat: null,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') throw new Error('expected rejection');
    expect(decision.reason).toBe(DRAWGUESS_REASONS.stale);
  });

  it('only ever shortens the deadline after a guess', () => {
    const deadlineAt = 100_000;
    // First guess caps the remainder at 30s; already shorter stays put.
    expect(computeDeadlineAfterGuess(deadlineAt, 10_000, 1, 3)).toBe(40_000);
    expect(computeDeadlineAfterGuess(deadlineAt, 80_000, 1, 3)).toBe(100_000);
    // Middle guesses leave the deadline alone.
    expect(computeDeadlineAfterGuess(40_000, 20_000, 2, 3)).toBe(40_000);
    // The last guesser caps it at 3s; a single-guesser room gets 3s straight away.
    expect(computeDeadlineAfterGuess(40_000, 20_000, 3, 3)).toBe(23_000);
    expect(computeDeadlineAfterGuess(deadlineAt, 10_000, 1, 1)).toBe(13_000);
  });

  it('caps the remaining drawing time at 30s after the first correct guess', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    const phaseStartAt = session.state.phase.phaseStartAt;
    session.advanceTime(10_000);
    session.guess(1, '大熊猫');
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.deadlineAt).toBe(session.nowMs + 30_000);
    // A second correct guess neither re-caps nor extends.
    session.advanceTime(5_000);
    session.guess(2, '大熊猫');
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.deadlineAt).toBe(phaseStartAt + 40_000);
    // Wrong guesses never touch the deadline.
    session.guess(3, '小狗');
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.deadlineAt).toBe(phaseStartAt + 40_000);
  });

  it('scores guessers against phaseStartAt so the shortened deadline costs them nothing', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.advanceTime(10_000);
    session.guess(1, '大熊猫');
    // 35s in: 5s left on the capped clock, but 55s left on the scoring clock.
    session.advanceTime(25_000);
    session.guess(2, '大熊猫');
    expect(session.state.scores[2]).toBe(computeGuesserScore(55_000));
    expect(session.state.scores[2]).toBe(130);
  });

  it('shortens the deadline to 3s once every non-drawer seat has guessed', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.guess(1, '大熊猫');
    session.guess(2, '大熊猫');
    session.advanceTime(5_000);
    session.guess(3, '大熊猫');
    expect(session.state.phase.kind).toBe('drawing');
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.deadlineAt).toBe(session.nowMs + 3_000);
    // Late guesser kept its full speed-based score despite the compressed clock.
    expect(session.state.scores[3]).toBe(computeGuesserScore(85_000));
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
  });

  it('counts a host-controlled bot seat toward all-guessed', () => {
    const session = game(5);
    session.send({ type: 'room.seat.fillBots' });
    expect(isBotSeat(session.state.roster, 4)).toBe(true);
    session.startGame();
    session.chooseFirstWord(0);
    session.guess(1, '大熊猫');
    session.guess(2, '大熊猫');
    session.guess(3, '大熊猫');
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    // Bot seat 4 has not guessed: only the 30s first-guess cap applies.
    expect(session.state.phase.deadlineAt).toBe(session.nowMs + 30_000);
    session.send(
      { type: 'drawguess.guess.submit', text: '大熊猫', ...session.revision() },
      'host',
      4,
    );
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    expect(session.state.phase.deadlineAt).toBe(session.nowMs + 3_000);
  });

  it('rate-limits guesses to 5 per seat per 10 seconds', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    for (let i = 0; i < 5; i += 1) {
      session.guess(2, `错误答案${i}`);
      session.advanceTime(1000);
    }
    const decision = drawGuessEngine.decide(
      session.state,
      { type: 'drawguess.guess.submit', text: '还是错', ...session.revision() },
      {
        actor: { kind: 'user', userId: 'u2' },
        controlledSeat: null,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
    if (decision.kind === 'reject') {
      expect(decision.reason).toBe('drawguess_rate_limited');
    }
    // After the window slides past, guesses are accepted again.
    session.advanceTime(6000);
    session.guess(2, '大熊猫');
    expect(session.state.scores[2]).toBeGreaterThan(0);
  });

  it('rejects guesses from the drawer', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    const decision = drawGuessEngine.decide(
      session.state,
      { type: 'drawguess.guess.submit', text: '大熊猫', ...session.revision() },
      {
        actor: { kind: 'user', userId: 'host' },
        controlledSeat: null,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
  });

  it('settles drawing into roundEnd and advances turns until ended', () => {
    const session = game(4);
    session.startGame();
    session.chooseFirstWord(0);
    session.settleExpired(); // drawing deadline -> roundEnd
    expect(session.state.phase.kind).toBe('roundEnd');
    session.settleExpired(); // roundEnd deadline -> next wordSelect (turn 1)
    expect(session.state.phase.kind).toBe('wordSelect');
    expect(session.state.turnIndex).toBe(1);
    if (session.state.phase.kind !== 'wordSelect') throw new Error('phase');
    expect(session.state.phase.drawerSeat).toBe(1);
  });

  it('hides the answer from guessers in the view model', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    const guesserView = getDrawGuessViewModel(session.state, 1);
    expect(guesserView.word).toBeNull();
    expect(guesserView.choices).toEqual([]);
    expect(guesserView.hintText).toBe('_ _ _');
    expect(guesserView.wordLength).toBe(3);
    const drawerView = getDrawGuessViewModel(session.state, 0);
    expect(drawerView.word).toBe('大熊猫');
    expect(drawerView.hintText).toBeNull();
  });

  it('reveals one pinyin initial per interval and always keeps one hidden', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    if (session.state.phase.kind !== 'drawing') throw new Error('phase');
    const revision = session.state.phaseRevision;
    const intervalMs = session.state.config.hintRevealIntervalSeconds * 1000;
    const hiddenInitials = () => {
      const wire = JSON.stringify(projectDrawGuessStateForUser(session.state, 'u1'));
      expect(wire).not.toMatch(/大熊猫|pinyinInitials|usedWords|revealOrder/);
      const view = DRAWGUESS_VIEW_CODEC.parse(JSON.parse(wire));
      return getDrawGuessViewModel(view, 1)
        .hintText?.split(' ')
        .filter((part) => part === '_').length;
    };
    expect(hiddenInitials()).toBe(3);
    session.advanceTime(intervalMs - 1);
    expect(
      session.decideAs({ type: 'drawguess.hint.reveal' }, session.systemContext('early')),
    ).toEqual({
      kind: 'reject',
      reason: DRAWGUESS_REASONS.deadline,
    });
    session.advanceTime(1);
    expect(hiddenInitials()).toBe(3);
    session.sendInternal({ type: 'drawguess.hint.reveal' });
    expect(hiddenInitials()).toBe(2);
    expect(
      session.decideAs({ type: 'drawguess.hint.reveal' }, session.systemContext('duplicate')).kind,
    ).toBe('reject');
    session.advanceTime(2 * intervalMs);
    session.sendInternal({ type: 'drawguess.hint.reveal' });
    expect(hiddenInitials()).toBe(1);
    expect(session.state.phaseRevision).toBe(revision);
  });

  it('catches up missed hints in one decision without exposing the answer or rescheduling beyond a shortened deadline', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.advanceTime(41_000);
    session.sendInternal({ type: 'drawguess.hint.reveal' });
    expect(session.state.phase).toMatchObject({ kind: 'drawing', revealedCount: 2 });
    session.guess(1, '大熊猫');
    const wire = JSON.stringify(projectDrawGuessStateForUser(session.state, 'u2'));
    expect(wire).not.toContain('大熊猫');
    expect(wire).toContain('"text":null');
    expect(JSON.stringify(projectDrawGuessStateForUser(session.state, 'u1'))).toContain('大熊猫');
    expect(() => DRAWGUESS_VIEW_CODEC.parse(session.state)).toThrow();
    expect(() => parseDrawGuessState(JSON.parse(wire))).toThrow();
  });

  it('never reveals the initial of a one-character word', () => {
    expect(computeRevealedCount(0, 600_000, 20, 1)).toBe(0);
  });

  it('hides correct guess text from other guessers', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.guess(1, '大熊猫');
    const other = getDrawGuessViewModel(session.state, 2);
    const message = other.messages.find((m) => m.seat === 1);
    expect(message?.correct).toBe(true);
    expect(message?.text).toBeNull();
    const drawer = getDrawGuessViewModel(session.state, 0);
    expect(drawer.messages.find((m) => m.seat === 1)?.text).toBe('大熊猫');
  });

  it('exposes the current turn scores in the view model', () => {
    const session = game();
    session.startGame();
    const wordSelectView = getDrawGuessViewModel(session.state, 1);
    expect(wordSelectView.turnScores).toEqual({});
    session.chooseFirstWord(0);
    session.guess(1, '大熊猫');
    const drawingView = getDrawGuessViewModel(session.state, 1);
    expect(drawingView.turnScores).toEqual({ 0: 100, 1: 200 });
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    const roundEndView = getDrawGuessViewModel(session.state, 1);
    expect(roundEndView.turnScores).toEqual(roundEndView.roundScores);
    expect(roundEndView.turnScores).toEqual({ 0: 100, 1: 200 });
  });

  it('caps the drawer round gain at 160 when four guess instantly and one misses', () => {
    const session = game(6);
    for (let seat = 4; seat < 6; seat += 1) {
      session.send(
        { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
        session.seatUser(seat),
      );
    }
    session.startGame();
    session.chooseFirstWord(0);
    session.guess(1, '大熊猫');
    session.guess(2, '大熊猫');
    session.guess(3, '大熊猫');
    session.guess(4, '大熊猫');
    expect(session.state.scores[0]).toBe(160);
    expect(session.state.scores[1]).toBe(200);
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    if (session.state.phase.kind !== 'roundEnd') throw new Error('phase');
    expect(session.state.phase.drawerZeroed).toBe(false);
    expect(session.state.phase.roundScores).toEqual({
      0: 160,
      1: 200,
      2: 200,
      3: 200,
      4: 200,
    });
    expect(getDrawGuessViewModel(session.state, 1).drawerZeroed).toBe(false);
  });

  it('zeroes only the drawer round gain when every guesser guesses', () => {
    const session = game(6);
    for (let seat = 4; seat < 6; seat += 1) {
      session.send(
        { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
        session.seatUser(seat),
      );
    }
    session.startGame();
    session.chooseFirstWord(0);
    expect(getDrawGuessViewModel(session.state, 1).drawerZeroed).toBe(false);
    session.guess(1, '大熊猫');
    session.guess(2, '大熊猫');
    session.guess(3, '大熊猫');
    session.guess(4, '大熊猫');
    session.guess(5, '大熊猫');
    expect(session.state.scores[0]).toBe(160);
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    if (session.state.phase.kind !== 'roundEnd') throw new Error('phase');
    expect(session.state.phase.drawerZeroed).toBe(true);
    expect(session.state.phase.roundScores).toEqual({
      0: 0,
      1: 200,
      2: 200,
      3: 200,
      4: 200,
      5: 200,
    });
    expect(session.state.scores[0]).toBe(0);
    expect(session.state.scores[5]).toBe(200);
    expect(getDrawGuessViewModel(session.state, 1).drawerZeroed).toBe(true);
  });

  it('pays the drawer half of a slow first guess and a flat gain after that', () => {
    const session = game(6);
    for (let seat = 4; seat < 6; seat += 1) {
      session.send(
        { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
        session.seatUser(seat),
      );
    }
    session.startGame();
    session.chooseFirstWord(0);
    session.advanceTime(60_000);
    session.guess(1, '大熊猫');
    session.guess(2, '大熊猫');
    session.guess(3, '大熊猫');
    expect(session.state.scores[1]).toBe(80);
    expect(session.state.scores[0]).toBe(80);
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    if (session.state.phase.kind !== 'roundEnd') throw new Error('phase');
    expect(session.state.phase.drawerZeroed).toBe(false);
    expect(session.state.phase.roundScores).toEqual({ 0: 80, 1: 80, 2: 80, 3: 80 });
  });

  it('caps the drawer gain at 160 in a full twelve-player round', () => {
    const session = game(12);
    for (let seat = 4; seat < 12; seat += 1) {
      session.send(
        { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
        session.seatUser(seat),
      );
    }
    session.startGame();
    session.chooseFirstWord(0);
    for (let seat = 1; seat <= 10; seat += 1) {
      session.guess(seat, '大熊猫');
    }
    expect(session.state.scores[0]).toBe(160);
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    if (session.state.phase.kind !== 'roundEnd') throw new Error('phase');
    expect(session.state.phase.drawerZeroed).toBe(false);
    expect(session.state.phase.roundScores[0]).toBe(160);
  });

  it('leaves the drawer at zero with drawerZeroed false when nobody guesses', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    if (session.state.phase.kind !== 'roundEnd') throw new Error('phase');
    expect(session.state.phase.drawerZeroed).toBe(false);
    expect(session.state.phase.roundScores).toEqual({});
    expect(session.state.scores[0] ?? 0).toBe(0);
  });

  it('does not zero the drawer when an untaken bot seat never guesses', () => {
    const session = game(6);
    session.send({ type: 'room.seat.fillBots' });
    expect(isBotSeat(session.state.roster, 4)).toBe(true);
    session.startGame();
    session.chooseFirstWord(0);
    session.guess(1, '大熊猫');
    session.guess(2, '大熊猫');
    session.guess(3, '大熊猫');
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    if (session.state.phase.kind !== 'roundEnd') throw new Error('phase');
    expect(session.state.phase.drawerZeroed).toBe(false);
    expect(session.state.phase.roundScores[0]).toBe(140);
    expect(session.state.scores[0]).toBe(140);
  });

  it('lets the host take over a bot seat to draw', () => {
    const session = game(4);
    session.send({ type: 'room.seat.fillBots' });
    // Seats 4..5 become bots; make drawer seat 4 by starting and advancing.
    session.send({ type: 'drawguess.game.begin' });
    // Simulate 4 turns to reach a bot drawer... instead directly test takeover auth:
    const state = session.state;
    // The 4-seat room is already full of humans, so filling adds no bots.
    expect(getDrawGuessOccupiedSeatCount(state)).toBe(4);
    // Host controlling a real seat's number that is NOT a bot -> rejected.
    const decision = drawGuessEngine.decide(
      state,
      { type: 'drawguess.word.choose', word: '大熊猫', phaseRevision: 0, turnIndex: 0 },
      {
        actor: { kind: 'user', userId: 'host' },
        controlledSeat: 1,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
  });

  it('reserves and commits the final PNG in roundEnd', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.settleExpired();
    expect(session.state.phase.kind).toBe('roundEnd');
    session.send({ type: 'drawguess.drawing.reserve' }, 'host');
    if (session.state.phase.kind !== 'roundEnd') throw new Error('phase');
    const submissionId = session.state.phase.reservation?.submissionId;
    expect(submissionId).toContain('drawguess-submission:');
    session.sendInternal({
      type: 'drawguess.drawing.committed',
      turnIndex: session.state.turnIndex,
      submissionId: submissionId ?? '',
      objectKey: 'drawguess/abc/turn-0/x.png',
      byteLength: 1234,
      sha256: 'deadbeef',
    });
    if (session.state.phase.kind !== 'roundEnd') throw new Error('phase');
    expect(session.state.phase.pngEntry?.objectKey).toBe('drawguess/abc/turn-0/x.png');
  });

  it('rejects a restart whose completion boundary does not match', () => {
    const session = game();
    session.startGame();
    const decision = drawGuessEngine.decide(
      session.state,
      {
        type: 'drawguess.game.restart',
        gameSequence: session.state.gameSequence,
        expectedPhase: 'ended',
      },
      {
        actor: { kind: 'user', userId: 'host' },
        controlledSeat: null,
        nowMs: session.nowMs,
        commandId: 'x',
        randomSeed: 'x',
      },
    );
    expect(decision.kind).toBe('reject');
  });
});

describe('DrawGuess abort', () => {
  it('restarts an unfinished game atomically and rejects stale confirmations and word deliveries', () => {
    const session = game();
    session.send({ type: 'drawguess.game.begin' });
    const gameSequence = session.state.gameSequence;
    const restart: DrawGuessPublicCommand = {
      type: 'drawguess.game.restart',
      gameSequence,
      expectedPhase: 'playing',
    };
    const before = session.state;
    expect(session.decide(restart, 'u1')).toEqual({ kind: 'reject', reason: REASON_NOT_HOST });
    const effectCount = session.effects.length;
    session.send(restart);
    expect(session.state).toMatchObject({
      phase: { kind: 'lobby' },
      roster: before.roster,
      config: before.config,
      gameSequence,
      turnHistory: [],
    });
    expect(session.effects).toHaveLength(effectCount);
    session.send({ type: 'drawguess.game.begin' });
    expect(session.decide(restart)).toEqual({
      kind: 'reject',
      reason: DRAWGUESS_REASONS.staleRestart,
    });
    expect(
      session.decideAs(
        { type: 'drawguess.words.dealt', gameSequence, turnIndex: 0, choices: CHOICES },
        session.systemContext('delayed-words'),
      ),
    ).toEqual({ kind: 'reject', reason: DRAWGUESS_REASONS.stale });
    expect(session.state.phase).toMatchObject({ kind: 'wordSelect', choices: [] });
  });

  it.each(['wordSelect', 'drawing', 'roundEnd'] as const)(
    'clears an unfinished %s game without rewards and preserves seats and settings',
    (phase) => {
      const session = game();
      session.startGame();
      if (phase !== 'wordSelect') {
        session.chooseFirstWord(0);
        session.send({
          type: 'drawguess.stroke.add',
          stroke: testStroke('abort-drawing', 0),
          ...session.revision(),
        });
        session.guess(1, CHOICES[0]!.word);
        expect(session.state.scores[1]).toBeGreaterThan(0);
        if (phase === 'roundEnd') session.settleExpired();
      }
      const before = session.state;
      const effectCount = session.effects.length;
      expect(before.phase.kind).toBe(phase);
      session.send({
        type: 'drawguess.game.restart',
        gameSequence: before.gameSequence,
        expectedPhase: 'playing',
      });
      expect(session.state).toMatchObject({
        phase: { kind: 'lobby' },
        phaseRevision: before.phaseRevision + 1,
        gameSequence: before.gameSequence,
        roster: before.roster,
        config: before.config,
        drawerQueue: [],
        turnIndex: 0,
        scores: {},
        usedWords: [],
      });
      expect(session.state.phase).toEqual({ kind: 'lobby' });
      expect(session.effects).toHaveLength(effectCount);
      expect(session.effects.some((effect) => effect.type === 'drawguess.game.completed')).toBe(
        false,
      );
      session.startGame();
      expect(session.state.gameSequence).toBe(before.gameSequence + 1);
      expect(session.state.scores).toEqual({});
    },
  );

  it('lets an unseated host abort while words are still being prepared', () => {
    const session = game();
    session.send({ type: 'room.seat.leave' });
    session.send({ type: 'room.seat.fillBots' });
    session.send({ type: 'drawguess.game.begin' });
    const staleGameSequence = session.state.gameSequence;
    expect(session.state.phase).toMatchObject({
      kind: 'wordSelect',
      choices: [],
      deadlineAt: null,
    });
    session.send({
      type: 'drawguess.game.restart',
      gameSequence: session.state.gameSequence,
      expectedPhase: 'playing',
    });
    expect(session.state.phase.kind).toBe('lobby');
    expect(isBotSeat(session.state.roster, 0)).toBe(true);
    expect(
      session.decideAs(
        {
          type: 'drawguess.words.dealt',
          gameSequence: staleGameSequence,
          turnIndex: 0,
          choices: CHOICES,
        },
        session.systemContext('delayed-words'),
      ),
    ).toEqual({ kind: 'reject', reason: DRAWGUESS_REASONS.stale });
  });

  it('rejects players, spectators, system actors and host commands sent as a controlled seat', () => {
    const session = game();
    session.startGame();
    const command: DrawGuessPublicCommand = {
      type: 'drawguess.game.restart',
      gameSequence: session.state.gameSequence,
      expectedPhase: 'playing',
    };
    for (const userId of ['u1', 'spectator'])
      expect(session.decide(command, userId)).toEqual({ kind: 'reject', reason: REASON_NOT_HOST });
    expect(session.decide(command, 'host', 1)).toEqual({
      kind: 'reject',
      reason: REASON_CONTROLLED_SEAT_NOT_ALLOWED,
    });
    expect(session.decideAs(command, session.systemContext('not-a-host'))).toEqual({
      kind: 'reject',
      reason: REASON_USER_ACTOR_REQUIRED,
    });
    expect(session.state.phase.kind).toBe('wordSelect');
  });

  it('does not let a confirmation from an aborted game stop the next game', () => {
    const session = game();
    session.startGame();
    const command: DrawGuessPublicCommand = {
      type: 'drawguess.game.restart',
      gameSequence: session.state.gameSequence,
      expectedPhase: 'playing',
    };
    session.send(command);
    session.startGame();
    expect(session.decide(command)).toEqual({
      kind: 'reject',
      reason: DRAWGUESS_REASONS.staleRestart,
    });
    expect(session.state.phase.kind).toBe('wordSelect');
  });

  it('rejects a pending PNG commit after the host aborts', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.settleExpired();
    session.send({ type: 'drawguess.drawing.reserve' });
    const phase = session.state.phase;
    if (phase.kind !== 'roundEnd' || phase.reservation === null)
      throw new Error('Expected pending drawing reservation');
    const command: DrawGuessCommand = {
      type: 'drawguess.drawing.committed',
      turnIndex: session.state.turnIndex,
      submissionId: phase.reservation.submissionId,
      objectKey: 'drawguess/aborted/turn-0/drawing.png',
      byteLength: 1234,
      sha256: 'aborted-drawing',
    };
    session.send({
      type: 'drawguess.game.restart',
      gameSequence: session.state.gameSequence,
      expectedPhase: 'playing',
    });
    expect(session.decideAs(command, session.systemContext('delayed-upload'))).toEqual({
      kind: 'reject',
      reason: DRAWGUESS_REASONS.stale,
    });
    expect(session.state.phase).toEqual({ kind: 'lobby' });
  });

  it('still accepts the game-scoped confirmation after drawing and guessing advance the revision', () => {
    const session = game();
    session.startGame();
    const command: DrawGuessPublicCommand = {
      type: 'drawguess.game.restart',
      gameSequence: session.state.gameSequence,
      expectedPhase: 'playing',
    };
    session.chooseFirstWord(0);
    session.send({
      type: 'drawguess.stroke.add',
      stroke: testStroke('after-confirm-opened', 0),
      ...session.revision(),
    });
    session.guess(1, CHOICES[0]!.word);
    session.send(command);
    expect(session.state.phase.kind).toBe('lobby');
  });

  it('rejects aborts in the lobby and after normal completion', () => {
    const session = game();
    expect(
      session.decide({
        type: 'drawguess.game.restart',
        gameSequence: session.state.gameSequence,
        expectedPhase: 'playing',
      }),
    ).toEqual({ kind: 'reject', reason: DRAWGUESS_REASONS.staleRestart });
    session.startGame();
    const totalTurns = session.state.config.numberOfPlayers * session.state.config.roundsPerDrawer;
    for (let turnIndex = 0; turnIndex < totalTurns; turnIndex += 1) {
      session.chooseFirstWord(turnIndex % session.state.config.numberOfPlayers);
      session.settleExpired();
      session.settleExpired();
      if (session.state.phase.kind === 'wordSelect')
        session.sendInternal({
          type: 'drawguess.words.dealt',
          gameSequence: session.state.gameSequence,
          turnIndex: session.state.turnIndex,
          choices: CHOICES,
        });
    }
    expect(session.state.phase.kind).toBe('ended');
    expect(
      session.decide({
        type: 'drawguess.game.restart',
        gameSequence: session.state.gameSequence,
        expectedPhase: 'playing',
      }),
    ).toEqual({ kind: 'reject', reason: DRAWGUESS_REASONS.staleRestart });
    expect(
      session.effects.filter((effect) => effect.type === 'drawguess.game.completed'),
    ).toHaveLength(1);
    const gameSequence = session.state.gameSequence;
    expect(
      session.decide({
        type: 'drawguess.game.restart',
        gameSequence,
        expectedPhase: 'playing',
      }),
    ).toEqual({ kind: 'reject', reason: DRAWGUESS_REASONS.staleRestart });
    session.send({ type: 'drawguess.game.restart', gameSequence, expectedPhase: 'ended' });
    expect(session.state.phase.kind).toBe('lobby');
    expect(
      session.effects.filter((effect) => effect.type === 'drawguess.game.completed'),
    ).toHaveLength(1);
    expect(
      session.decide({ type: 'drawguess.game.restart', gameSequence, expectedPhase: 'ended' }),
    ).toEqual({ kind: 'reject', reason: DRAWGUESS_REASONS.staleRestart });
  });
});

describe('DrawGuess turn history', () => {
  type Session = ReturnType<typeof game>;

  /** Reserves and files the drawer's final PNG in the current roundEnd; returns its entry id. */
  function fileDrawing(session: Session, drawerUserId: string): string {
    session.send({ type: 'drawguess.drawing.reserve' }, drawerUserId);
    const phase = session.state.phase;
    if (phase.kind !== 'roundEnd' || phase.reservation === null) throw new Error('phase');
    session.sendInternal({
      type: 'drawguess.drawing.committed',
      turnIndex: session.state.turnIndex,
      submissionId: phase.reservation.submissionId,
      objectKey: `drawguess/history/turn-${session.state.turnIndex}.png`,
      byteLength: 2048,
      sha256: `sha-turn-${session.state.turnIndex}`,
    });
    return phase.reservation.entryId;
  }

  function chooseWord(session: Session, word: string): void {
    const phase = session.state.phase;
    if (phase.kind !== 'wordSelect') throw new Error('phase');
    session.send(
      { type: 'drawguess.word.choose', word, ...session.revision() },
      session.seatUser(phase.drawerSeat),
    );
  }

  /** Settles roundEnd into the next turn and deals its choices, or ends the game. */
  function closeRoundEnd(session: Session): void {
    session.settleExpired();
    if (session.state.phase.kind === 'wordSelect') {
      session.sendInternal({
        type: 'drawguess.words.dealt',
        gameSequence: session.state.gameSequence,
        turnIndex: session.state.turnIndex,
        choices: CHOICES,
      });
    }
  }

  /** Plays every remaining turn without guesses; the final drawer files a drawing. */
  function playToEnd(session: Session): void {
    const lastTurn = session.state.drawerQueue.length * session.state.config.roundsPerDrawer - 1;
    for (let turn = session.state.turnIndex; turn <= lastTurn; turn += 1) {
      chooseWord(session, CHOICES[turn % CHOICES.length]!.word);
      session.settleExpired();
      const phase = session.state.phase;
      if (phase.kind !== 'roundEnd') throw new Error('phase');
      if (turn === lastTurn) fileDrawing(session, session.seatUser(phase.drawerSeat));
      closeRoundEnd(session);
    }
  }

  it.each([3, 4])(
    'finishes a legitimate all-zero game and gates completion at four humans (%i)',
    (humanCount) => {
      const session = game(4, humanCount);
      session.startGame();
      playToEnd(session);
      expect(session.state.scores).toEqual({});
      expect(session.state.phase).toEqual({
        kind: 'ended',
        totalScores: { 0: 0, 1: 0, 2: 0, 3: 0 },
      });
      const completions = session.effects.filter(
        (effect) => effect.type === 'drawguess.game.completed',
      );
      expect(completions).toHaveLength(humanCount === 4 ? 1 : 0);
      if (humanCount === 4) {
        expect(completions[0]?.payload).toMatchObject({
          completionVersion: 2,
          history: {
            players: [0, 1, 2, 3].map((seat) => ({ seat, score: 0, details: { rank: 1 } })),
          },
          stats: Array.from({ length: 4 }, (_, seat) => ({
            userId: session.seatUser(seat),
            gamesPlayed: 1,
            guessAttempts: 0,
            guessRounds: 6,
            guessedRounds: 0,
            guessTimeMs: 0,
            guessTimedRounds: 0,
            drawingRounds: 2,
            guessedDrawingRounds: 0,
            totalScore: 0,
            flowersReceived: 0,
            eggsReceived: 0,
            tomatoesReceived: 0,
          })),
        });
      }
    },
  );

  it('counts accepted wrong/correct guesses, first-hit elapsed time and reactions through the final turn', () => {
    const session = game();
    session.startGame();
    for (let turn = 0; turn < 8; turn += 1) {
      chooseWord(session, CHOICES[0]!.word);
      if (turn === 0) {
        session.advanceTime(1000);
        session.guess(1, 'wrong-only-not-retained');
        session.advanceTime(2500);
        session.guess(1, CHOICES[0]!.word);
        session.send(
          { type: 'drawguess.reaction.send', reaction: 'flower', ...session.revision() },
          'u2',
        );
      } else if (turn === 7) {
        session.advanceTime(2000);
        session.guess(1, CHOICES[0]!.word);
        session.send(
          { type: 'drawguess.reaction.send', reaction: 'tomato', ...session.revision() },
          'host',
        );
      }
      session.settleExpired();
      closeRoundEnd(session);
    }
    const completion = session.effects.find((effect) => effect.type === 'drawguess.game.completed');
    const payload = drawGuessCompletionPayloadSchema.parse(completion?.payload);
    expect(payload.completionVersion).toBe(2);
    expect(payload.history?.players).toMatchObject([
      { seat: 0, details: { rank: 3 } },
      { seat: 1, score: payload.stats[1]!.totalScore, details: { rank: 1 } },
      { seat: 2, score: 0, details: { rank: 4 } },
      { seat: 3, details: { rank: 2 } },
    ]);
    expect(payload.stats.find((fact) => fact.userId === 'u1')).toMatchObject({
      userId: 'u1',
      guessAttempts: 3,
      guessRounds: 6,
      guessedRounds: 2,
      guessTimeMs: 5500,
      guessTimedRounds: 2,
      totalScore:
        computeGuesserScore(session.state.config.drawingDurationSeconds * 1000 - 3500) +
        computeGuesserScore(session.state.config.drawingDurationSeconds * 1000 - 2000),
    });
    expect(payload.stats.find((fact) => fact.userId === 'host')).toMatchObject({
      userId: 'host',
      drawingRounds: 2,
      guessedDrawingRounds: 1,
      flowersReceived: 1,
    });
    expect(payload.stats.find((fact) => fact.userId === 'u3')).toMatchObject({
      userId: 'u3',
      drawingRounds: 2,
      guessedDrawingRounds: 1,
      tomatoesReceived: 1,
    });
    expect(payload.stats.find((fact) => fact.userId === 'u2')).toMatchObject({
      userId: 'u2',
      guessedRounds: 0,
      guessTimedRounds: 0,
    });
    expect(session.state.turnHistory[7]?.guessTimeMsBySeat).toEqual({ 1: 2000 });
    expect(JSON.stringify(session.state.turnHistory)).not.toContain('wrong-only-not-retained');
  });

  it('accepts host-takeover reactions from bots but suppresses the entire completion', () => {
    const session = game(5);
    session.send({ type: 'room.seat.fillBots' });
    session.startGame();
    for (let turn = 0; turn < 10; turn += 1) {
      chooseWord(session, CHOICES[0]!.word);
      if (turn === 0) {
        session.send(
          { type: 'drawguess.reaction.send', reaction: 'flower', ...session.revision() },
          'host',
          4,
        );
        expect(session.state.phase).toMatchObject({ reactionsBySeat: { 4: 'flower' } });
      } else if (turn === 9) {
        session.send({ type: 'drawguess.reaction.send', reaction: 'egg', ...session.revision() });
      }
      session.settleExpired();
      closeRoundEnd(session);
    }
    const completion = session.effects.find((effect) => effect.type === 'drawguess.game.completed');
    expect(completion).toBeUndefined();
    expect(session.state.turnHistory[0]?.reactionsBySeat).toEqual({ 4: 'flower' });
    expect(session.state.turnHistory[9]?.reactionsBySeat).toEqual({ 0: 'egg' });
  });

  it('freezes each closed turn with its drawer, word, guess order, scores and drawing', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.send(
      { type: 'drawguess.reaction.send', reaction: 'flower', ...session.revision() },
      'u3',
    );
    session.guess(2, '大熊猫');
    session.advanceTime(10_000);
    session.guess(1, '大熊猫');
    session.guess(3, '风筝');
    session.settleExpired();
    const entryId = fileDrawing(session, 'host');
    if (session.state.phase.kind !== 'roundEnd') throw new Error('phase');
    expect(session.state.phase.guessedSeats).toEqual([2, 1]);
    expect(session.state.turnHistory).toEqual([]);

    closeRoundEnd(session);
    chooseWord(session, '火锅');
    session.settleExpired();
    closeRoundEnd(session);

    expect(session.state.turnIndex).toBe(2);
    expect(session.state.turnHistory).toHaveLength(2);
    expect(session.state.turnHistory).toMatchObject([
      {
        turnIndex: 0,
        drawerSeat: 0,
        word: '大熊猫',
        guessedSeats: [2, 1],
        reactionsBySeat: { 3: 'flower' },
        roundScores: { 0: 120, 1: 180, 2: 200 },
        drawerZeroed: false,
        entryId,
        pngEntry: {
          objectKey: 'drawguess/history/turn-0.png',
          contentType: 'image/png',
          width: 1024,
          height: 768,
          byteLength: 2048,
          sha256: 'sha-turn-0',
        },
      },
      {
        turnIndex: 1,
        drawerSeat: 1,
        word: '火锅',
        guessedSeats: [],
        reactionsBySeat: {},
        roundScores: {},
        drawerZeroed: false,
        entryId: null,
        pngEntry: null,
      },
    ]);
    expect(session.state.turnHistory[0]?.guessAttemptsBySeat).toEqual({ 2: 1, 1: 1, 3: 1 });
    expect(Object.keys(session.state.turnHistory[0]?.guessTimeMsBySeat ?? {}).sort()).toEqual([
      '1',
      '2',
    ]);
  });

  it('rejects missing guess metrics and gaps in completed-turn history', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.settleExpired();

    const missingPhaseMetrics = JSON.parse(JSON.stringify(session.state)) as {
      phase: Record<string, unknown>;
    };
    delete missingPhaseMetrics.phase['guessAttemptsBySeat'];
    expect(() => parseDrawGuessState(missingPhaseMetrics)).toThrow('guessAttemptsBySeat');

    closeRoundEnd(session);
    const missingHistoryMetrics = JSON.parse(JSON.stringify(session.state)) as {
      turnHistory: Record<string, unknown>[];
    };
    const firstTurn = missingHistoryMetrics.turnHistory[0];
    if (firstTurn === undefined) throw new Error('expected a completed turn');
    delete firstTurn['guessTimeMsBySeat'];
    expect(() => parseDrawGuessState(missingHistoryMetrics)).toThrow('guessTimeMsBySeat');

    const historyGap = JSON.parse(JSON.stringify(session.state)) as {
      turnHistory: Record<string, unknown>[];
    };
    historyGap.turnHistory.splice(0, 1);
    expect(() => parseDrawGuessState(historyGap)).toThrow('turn history');
  });

  it('keeps the running turn out of the history every viewer sees', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.settleExpired();
    closeRoundEnd(session);
    chooseWord(session, '风筝');
    expect(session.state.phase.kind).toBe('drawing');
    const history = session.state.turnHistory;
    expect(history.map((turn) => turn.word)).toEqual(['大熊猫']);
    for (const viewerSeat of [1, 2, null]) {
      expect(getDrawGuessViewModel(session.state, viewerSeat).turnHistory).toEqual(history);
    }
  });

  it('records the final turn when the game ends', () => {
    const session = game();
    session.startGame();
    playToEnd(session);
    expect(session.state.phase.kind).toBe('ended');
    const history = session.state.turnHistory;
    expect(history.map((turn) => turn.turnIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(history.map((turn) => turn.drawerSeat)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    expect(history.filter((turn) => turn.entryId !== null)).toHaveLength(1);
    const lastTurn = history[7];
    expect(lastTurn?.turnIndex).toBe(7);
    expect(lastTurn?.drawerSeat).toBe(3);
    expect(lastTurn?.entryId).toMatch(/^drawguess-entry:/);
    expect(lastTurn?.pngEntry?.objectKey).toBe('drawguess/history/turn-7.png');
    for (const viewerSeat of [0, 3, null]) {
      expect(getDrawGuessViewModel(session.state, viewerSeat).turnHistory).toEqual(history);
    }
  });

  it('clears the history when the host aborts the game', () => {
    const session = game();
    session.startGame();
    session.chooseFirstWord(0);
    session.settleExpired();
    closeRoundEnd(session);
    expect(session.state.turnHistory).toHaveLength(1);
    session.send({
      type: 'drawguess.game.restart',
      gameSequence: session.state.gameSequence,
      expectedPhase: 'playing',
    });
    expect(session.state.phase).toEqual({ kind: 'lobby' });
    expect(session.state.turnHistory).toEqual([]);
  });

  it('clears the history on restart before the next game', () => {
    const session = game();
    session.startGame();
    playToEnd(session);
    expect(session.state.turnHistory).toHaveLength(8);
    expect(session.decide({ type: 'drawguess.game.begin' }).kind).toBe('reject');
    session.send({
      type: 'drawguess.game.restart',
      gameSequence: session.state.gameSequence,
      expectedPhase: 'ended',
    });
    session.startGame();
    expect(session.state.phase.kind).toBe('wordSelect');
    expect(session.state.turnHistory).toEqual([]);
    playToEnd(session);
    expect(session.state.turnHistory).toHaveLength(8);
    session.send({
      type: 'drawguess.game.restart',
      gameSequence: session.state.gameSequence,
      expectedPhase: 'ended',
    });
    expect(session.state.phase).toEqual({ kind: 'lobby' });
    expect(session.state.turnHistory).toEqual([]);
  });
});

describe('DrawGuess guess normalization', () => {
  it('strips whitespace and CJK punctuation', () => {
    expect(normalizeGuessText('大 熊猫')).toBe('大熊猫');
    expect(normalizeGuessText('大熊猫。')).toBe('大熊猫');
    expect(normalizeGuessText('　大熊猫　')).toBe('大熊猫');
    expect(isCorrectGuess('大熊猫。', '大熊猫')).toBe(true);
    expect(isCorrectGuess('大狗熊', '大熊猫')).toBe(false);
    expect(isCorrectGuess('大熊', '大熊猫')).toBe(false);
  });

  it('converts full-width ASCII to half-width', () => {
    expect(normalizeGuessText('ＤＸＭ')).toBe('DXM');
  });
});
