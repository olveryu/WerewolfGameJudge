/** Forehead rules through commands: acceptance A1, C1–C3, D1, D2, E1, F1 and F2. */

import { describe, expect, it } from 'vitest';

import {
  REASON_CONTROLLED_SEAT_NOT_ALLOWED,
  REASON_CONTROLLED_SEAT_NOT_BOT,
  REASON_NOT_HOST,
  REASON_NOT_SEATED,
  REASON_SEAT_EMPTY,
} from '../../../platform/protocol/reasons';
import type { ForeheadTurnCommand } from '../commands/types';
import { FOREHEAD_REASONS } from '../domain/decision';
import { getForeheadSeatStatus } from '../domain/progress';
import { foreheadEngine, getForeheadLifecycle } from '../engine';
import { foreheadCompletionPayloadSchema } from '../publicStats';
import { DEFAULT_FOREHEAD_CONFIG, type ForeheadMatch } from '../state/types';
import { createTable, endedResult, startTable, startTableAt, type TurnPlay } from './table';

const FREE: TurnPlay = { asked: false, guess: 'none' };
const SOLVE: TurnPlay = { asked: false, guess: 'right' };

const statusOf = (match: ForeheadMatch, seat: number) =>
  getForeheadSeatStatus(match.players[seat]!);

/** The packs behind the cards on the table, by the letter their ids start with. */
const packsOf = (match: ForeheadMatch) =>
  [
    ...new Set(match.players.flatMap((player) => player.candidateIds).map((id) => id.slice(0, 1))),
  ].sort();

describe('Forehead lobby', () => {
  it('defaults to four seats and the animal pack, and refuses other sizes', () => {
    expect(DEFAULT_FOREHEAD_CONFIG).toEqual({ numberOfPlayers: 4, themes: ['animals'] });
    for (const numberOfPlayers of [1, 9, 2.5]) {
      expect(() => createTable({ config: { numberOfPlayers }, humans: 0 })).toThrow(
        FOREHEAD_REASONS.config,
      );
    }
    for (const numberOfPlayers of [2, 8]) {
      const table = startTable({ config: { numberOfPlayers } });
      expect(table.match.players).toHaveLength(numberOfPlayers);
      expect(getForeheadLifecycle(table.state)).toBe('ongoing');
    }
  });

  it('starts for the host only, with every seat taken and in the room the command meant', () => {
    const table = createTable({ humans: 3 });
    const begin = {
      type: 'forehead.game.begin',
      gameSequence: 0,
      expectedPhase: 'lobby',
      expectedThemes: table.state.config.themes,
    } as const;
    table.session.expectReject(begin, FOREHEAD_REASONS.full);
    table.fillBots();
    table.session.expectReject(begin, REASON_NOT_HOST, 'u1');
    table.session.expectReject(begin, REASON_CONTROLLED_SEAT_NOT_ALLOWED, 'host', 3);
    table.session.expectReject({ ...begin, gameSequence: 1 }, FOREHEAD_REASONS.phase);
    table.begin();
    table.session.expectReject(begin, FOREHEAD_REASONS.phase);
    table.session.expectReject({ ...begin, gameSequence: 1 }, FOREHEAD_REASONS.phase);
  });

  it('deals from the room’s packs, so a change of settings is what the next game is dealt from', () => {
    const table = createTable({ config: { numberOfPlayers: 8 } });
    table.begin();
    expect(table.match.themes).toEqual(['animals']);
    expect(packsOf(table.match)).toEqual(['A']);
    table.restart();
    table.send({
      type: 'forehead.config.update',
      gameSequence: 1,
      expectedPhase: 'lobby',
      config: { numberOfPlayers: 8, themes: ['objects', 'jobs'] },
    });
    table.begin();
    expect(table.match.themes).toEqual(['objects', 'jobs']);
    expect(packsOf(table.match)).toEqual(['I', 'J']);
    // Starting a game chooses nothing: the room keeps the packs for the game after.
    table.restart();
    expect(table.state.config).toEqual({ numberOfPlayers: 8, themes: ['objects', 'jobs'] });
    table.begin();
    expect(packsOf(table.match)).toEqual(['I', 'J']);
  });

  it('lets a host who only manages the room start the game', () => {
    const table = startTable({ config: { numberOfPlayers: 2 }, isHostSeated: false });
    expect(table.match.players.map((player) => player.userId)).toEqual(['u0', 'u1']);
  });

  it('updates settings for the host in the same lobby only, never stranding a player', () => {
    const table = createTable({ humans: 3 });
    const update = {
      type: 'forehead.config.update',
      gameSequence: 0,
      expectedPhase: 'lobby',
      config: { numberOfPlayers: 3, themes: ['objects', 'jobs'] },
    } as const;
    table.session.expectReject(update, REASON_NOT_HOST, 'u1');
    table.session.expectReject({ ...update, gameSequence: 1 }, FOREHEAD_REASONS.phase);
    table.session.expectReject(
      { ...update, config: { ...update.config, numberOfPlayers: 2 } },
      FOREHEAD_REASONS.occupied,
    );
    for (const themes of [[], ['jobs', 'objects'], ['jobs', 'jobs']] as const) {
      table.session.expectReject(
        { ...update, config: { ...update.config, themes } },
        FOREHEAD_REASONS.config,
      );
    }
    table.send(update);
    expect(table.state.config).toEqual(update.config);
    // Saving the same choice again changes nothing.
    const { phaseRevision } = table.state;
    table.send({ ...update, config: { numberOfPlayers: 3, themes: ['objects', 'jobs'] } });
    expect(table.state.phaseRevision).toBe(phaseRevision);
    table.begin();
    table.session.expectReject({ ...update, gameSequence: 1 }, FOREHEAD_REASONS.phase);
  });

  it('keeps seats closed during a game while a profile may still refresh', () => {
    const table = startTable({ humans: 3 });
    for (const command of [
      { type: 'room.seat.take', seat: 3, profile: { displayName: 'late' } },
      { type: 'room.seat.leave' },
      { type: 'room.seat.fillBots' },
      { type: 'room.seat.clear' },
      { type: 'room.seat.kick', seat: 1 },
    ] as const) {
      table.session.expectReject(command, FOREHEAD_REASONS.phase);
    }
    table.send({ type: 'room.profile.update', profile: { displayName: '新名字' } }, 'u1');
    expect(table.match.players[1]!.profile?.displayName).toBe('新名字');
  });
});

describe('Forehead restart', () => {
  it('resets to preparation only for the host and the intended game and phase', () => {
    const table = startTable({ config: { numberOfPlayers: 3, themes: ['animals', 'jobs'] } });
    const { roster, config } = table.state;
    const restart = {
      type: 'forehead.game.restart',
      gameSequence: 1,
      expectedPhase: 'playing',
    } as const;
    table.session.expectReject(restart, REASON_NOT_HOST, 'u1');
    table.session.expectReject({ ...restart, gameSequence: 0 }, FOREHEAD_REASONS.phase);
    table.session.expectReject({ ...restart, expectedPhase: 'ended' }, FOREHEAD_REASONS.phase);
    table.turn({ asked: true, guess: 'wrong' });
    table.marks(1, table.distractorsOf(1).slice(0, 2));
    table.restart();
    // The table stays as it was; the deal is gone and nobody is told the game had no solver.
    expect(table.state).toMatchObject({
      gameSequence: 1,
      roster,
      config,
      phase: { kind: 'lobby', endedWithoutSolver: false },
    });
    // The next deal starts clean: no question, no wrong card and no crossed-out card is left.
    table.begin();
    expect(table.state.gameSequence).toBe(2);
    expect(table.match).toMatchObject({ lap: 1, turnSequence: 1, step: 'ask' });
    expect(
      table.match.players.map(({ askCount, wrongIds, excludedIds }) => [
        askCount,
        wrongIds,
        excludedIds,
      ]),
    ).toEqual(Array.from({ length: 3 }, () => [0, [], []]));
  });

  it('returns an ended game to preparation without another settlement', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.turn(SOLVE);
    table.turn(SOLVE);
    expect(table.session.effects).toHaveLength(1);
    const restart = {
      type: 'forehead.game.restart',
      gameSequence: 1,
      expectedPhase: 'ended',
    } as const;
    table.session.expectReject(restart, REASON_NOT_HOST, 'u1');
    // A question asked while the game still ran cannot answer for the finished one.
    table.session.expectReject({ ...restart, expectedPhase: 'playing' }, FOREHEAD_REASONS.phase);
    // A finished game takes no new deal either: it goes back to preparation first.
    table.session.expectReject(
      {
        type: 'forehead.game.begin',
        gameSequence: 1,
        expectedPhase: 'lobby',
        expectedThemes: table.state.config.themes,
      },
      FOREHEAD_REASONS.phase,
    );
    table.restart();
    expect(table.state.phase).toEqual({ kind: 'lobby', endedWithoutSolver: false });
    expect(table.session.effects).toHaveLength(1);
  });
});

describe('Forehead turn steps and costs', () => {
  it('deals a first turn that waits for its question and has cost nobody anything', () => {
    const table = startTableAt(2);
    expect(table.currentSeat).toBe(2);
    expect(table.match).toMatchObject({ cursor: 0, lap: 1, turnSequence: 1, step: 'ask' });
    expect(table.penalties).toEqual([0, 0, 0, 0]);
  });

  it.each([
    [0, 'neither asks nor guesses', { asked: false, guess: 'none' }],
    [1, 'asks and does not guess', { asked: true, guess: 'none' }],
    [1, 'does not ask and guesses wrong', { asked: false, guess: 'wrong' }],
    [2, 'asks and guesses wrong', { asked: true, guess: 'wrong' }],
    [1, 'asks and guesses right', { asked: true, guess: 'right' }],
    [0, 'does not ask and guesses right', { asked: false, guess: 'right' }],
  ] as const)('costs a penalty of %i when the seat %s', (cost, _name, play) => {
    const table = startTableAt(1);
    table.turn(play);
    expect(table.penalties).toEqual([0, cost, 0, 0]);
    expect(statusOf(table.match, 1)).toBe(play.guess === 'right' ? 'solved' : 'active');
    // The next seat's turn is open at its question, and opening it cost nothing.
    expect(table.currentSeat).toBe(2);
    expect(table.match).toMatchObject({ turnSequence: 2, step: 'ask' });
  });

  it.each([
    [true, 1],
    [false, 0],
  ] as const)(
    'settles the question first (asked: %s) and waits for the guess in the same turn',
    (asked, cost) => {
      const table = startTableAt(1);
      table.ask(asked);
      // A question is charged the moment the seat says it asked, not when the turn ends.
      expect(table.penalties).toEqual([0, cost, 0, 0]);
      expect(table.currentSeat).toBe(1);
      expect(table.match).toMatchObject({ turnSequence: 1, step: 'guess' });
      table.pass();
      expect(table.penalties).toEqual([0, cost, 0, 0]);
      expect(table.currentSeat).toBe(2);
    },
  );

  it('takes one answer a step: the other step’s commands are refused and charge nothing', () => {
    const table = startTableAt(1);
    const scope = table.scope();
    const { answerId } = table.match.players[1]!;
    const [distractor] = table.distractorsOf(1);
    // The question is still open: no way past it, and no guess, right or wrong.
    for (const command of [
      { type: 'forehead.turn.pass', ...scope },
      { type: 'forehead.turn.guess', ...scope, cardId: answerId },
      { type: 'forehead.turn.guess', ...scope, cardId: distractor! },
    ] as const) {
      table.session.expectReject(command, FOREHEAD_REASONS.turn, 'u1');
    }
    table.ask(true);
    // The question is settled: pressing either answer again neither charges nor refunds.
    for (const asked of [true, false]) {
      table.session.expectReject(
        { type: 'forehead.turn.ask', ...scope, asked },
        FOREHEAD_REASONS.turn,
        'u1',
      );
    }
    expect(table.penalties).toEqual([0, 1, 0, 0]);
    expect(table.match.players[1]).toMatchObject({ solvedLap: null, wrongIds: [] });
    expect(table.match).toMatchObject({ turnSequence: 1, step: 'guess' });
  });

  describe.each(['skip', 'removal'] as const)('a host %s of the acting seat', (action) => {
    it.each([
      ['before its question is settled', null, 0],
      ['after it said it asked nothing', false, 0],
      ['after it said it asked', true, 1],
    ] as const)('ends the turn %s and keeps what it cost', (_when, asked, cost) => {
      const table = startTableAt(1);
      if (asked !== null) table.ask(asked);
      if (action === 'skip') table.skip();
      else table.remove(1);
      expect(table.penalties).toEqual([0, cost, 0, 0]);
      expect(statusOf(table.match, 1)).toBe(action === 'skip' ? 'active' : 'exited');
      expect(table.currentSeat).toBe(2);
      expect(table.match).toMatchObject({ turnSequence: 2, step: 'ask' });
    });
  });

  it('charges only the questions a seat says it asked, lap after lap and past the fifth', () => {
    const table = startTableAt(0);
    for (let lap = 1; lap <= 6; lap += 1) {
      expect(table.match.lap).toBe(lap);
      table.turn({ asked: true, guess: 'none' });
      table.turn({ asked: lap % 2 === 0, guess: 'none' });
      table.turn(FREE);
      table.turn({ asked: false, guess: 'wrong' });
    }
    expect(table.match.lap).toBe(7);
    expect(table.match.players.map((player) => player.askCount)).toEqual([6, 3, 0, 0]);
    expect(table.penalties).toEqual([6, 3, 0, 6]);
  });

  it('charges the last guessing seat nothing for a turn it is only handed', () => {
    const table = startTableAt(0, { config: { numberOfPlayers: 2 } });
    table.turn({ asked: true, guess: 'none' });
    table.turn(SOLVE);
    // Only seat 0 is left: its new turn is open, and free until it asks.
    expect(table.currentSeat).toBe(0);
    expect(table.penalties).toEqual([1, 0]);
    table.turn({ asked: true, guess: 'right' });
    expect(endedResult(table.state).rows.map((row) => row.askCount)).toEqual([2, 0]);
  });

  it('ends one turn for a button pressed twice, without a second charge', () => {
    const table = startTableAt(0);
    const ask = { type: 'forehead.turn.ask', ...table.scope(), asked: true } as const;
    table.ask(true);
    const pass = { type: 'forehead.turn.pass', ...table.scope() } as const;
    table.pass();
    // Both arrive again in seat 1's turn: neither is seat 0's to give any more.
    table.session.expectReject(ask, FOREHEAD_REASONS.turn, 'host');
    table.session.expectReject(pass, FOREHEAD_REASONS.turn, 'host');
    expect(table.penalties).toEqual([1, 0, 0, 0]);
    expect(table.match).toMatchObject({ turnSequence: 2, step: 'ask' });
  });

  it('refuses every unavailable card with one reason and never charges for it', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    const seat = table.currentSeat;
    table.ask(false);
    const wrong = table.miss();
    table.idleTo(seat);
    table.ask(false);
    const [userId] = table.actorOf(seat);
    const otherAnswer = table.match.players[1 - seat]!.answerId;
    for (const cardId of [wrong, otherAnswer, 'I01', 'nope']) {
      table.session.expectReject(
        { type: 'forehead.turn.guess', ...table.scope(), cardId },
        FOREHEAD_REASONS.card,
        userId,
      );
    }
    // Only the one wrong card counts, and the turn still waits for a guess it can take.
    expect(table.penalties[seat]).toBe(1);
    table.solve();
    expect(statusOf(table.match, seat)).toBe('solved');
  });

  it('lets a seat miss all 23 distractors and still solve with the last card', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    const seat = table.currentSeat;
    for (let miss = 0; miss < 23; miss += 1) {
      table.idleTo(seat);
      table.turn({ asked: false, guess: 'wrong' });
    }
    table.idleTo(seat);
    table.turn(SOLVE);
    expect(table.penalties[seat]).toBe(23);
    expect(statusOf(table.match, seat)).toBe('solved');
  });
});

describe('Forehead turn ring', () => {
  it('starts a lap at the drawn first seat, without a lap limit or a growing state', () => {
    const table = startTableAt(2);
    expect(table.match.order).toEqual([2, 3, 0, 1]);
    const laps: number[] = [];
    for (let turn = 0; turn < 28; turn += 1) {
      laps.push(table.match.lap);
      table.turn({ asked: true, guess: 'none' });
    }
    expect(laps).toEqual(Array.from({ length: 28 }, (_, turn) => 1 + Math.floor(turn / 4)));
    expect(table.match.lap).toBe(8);
    const size = JSON.stringify(table.state).length;
    for (let turn = 0; turn < 40; turn += 1) table.turn({ asked: true, guess: 'none' });
    expect(JSON.stringify(table.state).length - size).toBeLessThan(8);
  });

  it('adds a lap when passing the start although its seat has already solved', () => {
    // The design's own example: ring 3, 4, 1, 2; seats 3 and 4 solved; seat 2 passes to seat 1.
    const table = startTableAt(2);
    table.turn(SOLVE);
    table.turn(SOLVE);
    expect([table.currentSeat, table.match.lap]).toEqual([0, 1]);
    table.turn(FREE);
    expect([table.currentSeat, table.match.lap]).toEqual([1, 1]);
    table.turn(FREE);
    expect([table.currentSeat, table.match.lap]).toEqual([0, 2]);
  });

  it('hands the last guessing seat turn after turn, each from its question, and rejects its old commands', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.turn(SOLVE);
    const seat = table.currentSeat;
    const [userId] = table.actorOf(seat);
    const stale = table.scope();
    const { lap } = table.match;
    table.turn({ asked: true, guess: 'none' });
    expect(table.currentSeat).toBe(seat);
    expect(table.match).toMatchObject({
      turnSequence: stale.turnSequence + 1,
      lap: lap + 1,
      step: 'ask',
    });
    // Following itself is no shortcut: the new turn takes no guess before its own question.
    table.session.expectReject(
      { type: 'forehead.turn.pass', ...table.scope() },
      FOREHEAD_REASONS.turn,
      userId,
    );
    for (const command of [
      { type: 'forehead.turn.ask', ...stale, asked: true },
      { type: 'forehead.turn.pass', ...stale },
      { type: 'forehead.turn.guess', ...stale, cardId: table.match.players[seat]!.answerId },
    ] as const) {
      table.session.expectReject(command, FOREHEAD_REASONS.turn, userId);
    }
    table.turn({ asked: true, guess: 'none' });
    expect(table.match.players[seat]!.askCount).toBe(2);
    expect(table.match.turnSequence).toBe(stale.turnSequence + 2);
  });
});

describe('Forehead turn ownership and races', () => {
  it('accepts each step of a turn from the acting player only', () => {
    const table = startTable({ humans: 3 });
    table.idleTo(1);
    const refuseOthers = (command: ForeheadTurnCommand) => {
      table.session.expectReject(command, FOREHEAD_REASONS.notYourTurn, 'u2');
      table.session.expectReject(command, FOREHEAD_REASONS.notYourTurn, 'host');
      table.session.expectReject(command, FOREHEAD_REASONS.notYourTurn, 'host', 3);
      table.session.expectReject(command, REASON_CONTROLLED_SEAT_NOT_BOT, 'host', 1);
      table.session.expectReject(command, REASON_NOT_HOST, 'u2', 3);
      table.session.expectReject(command, REASON_NOT_SEATED, 'outsider');
      table.session.expectReject({ ...command, seat: 2 }, FOREHEAD_REASONS.turn, 'u1');
      table.session.expectReject({ ...command, gameSequence: 9 }, FOREHEAD_REASONS.turn, 'u1');
      table.session.expectReject(
        { ...command, turnSequence: command.turnSequence + 1 },
        FOREHEAD_REASONS.turn,
        'u1',
      );
    };
    refuseOthers({ type: 'forehead.turn.ask', ...table.scope(), asked: true });
    table.ask(true);
    refuseOthers({ type: 'forehead.turn.pass', ...table.scope() });
    refuseOthers({
      type: 'forehead.turn.guess',
      ...table.scope(),
      cardId: table.match.players[1]!.answerId,
    });
    expect(table.penalties).toEqual([0, 1, 0, 0]);
    expect(table.match.players[1]!.solvedLap).toBeNull();
  });

  it('resolves the acting seat’s answer against a skip by arrival, one turn either way', () => {
    const passFirst = startTableAt(1);
    passFirst.ask(true);
    const skip = { type: 'forehead.turn.skip', ...passFirst.scope() } as const;
    passFirst.pass();
    passFirst.session.expectReject(skip, FOREHEAD_REASONS.skipTarget);

    const skipFirst = startTableAt(1);
    skipFirst.ask(true);
    const pass = { type: 'forehead.turn.pass', ...skipFirst.scope() } as const;
    skipFirst.skip();
    skipFirst.session.expectReject(pass, FOREHEAD_REASONS.turn, 'u1');

    for (const table of [passFirst, skipFirst]) {
      expect(table.currentSeat).toBe(2);
      expect(table.penalties).toEqual([0, 1, 0, 0]);
    }

    // A skip that lands before the question is answered leaves nothing to charge.
    const beforeAsk = startTableAt(1);
    const ask = { type: 'forehead.turn.ask', ...beforeAsk.scope(), asked: true } as const;
    beforeAsk.skip();
    beforeAsk.session.expectReject(ask, FOREHEAD_REASONS.turn, 'u1');
    expect(beforeAsk.penalties).toEqual([0, 0, 0, 0]);
  });

  it('honors a pending skip after the question arrives first, keeping its penalty', () => {
    const table = startTableAt(1);
    const turn = table.scope();
    const pendingSkip = { type: 'forehead.turn.skip', ...turn } as const;
    table.ask(true);
    expect(table.scope()).toEqual(turn);

    table.send(pendingSkip);

    expect(table.penalties).toEqual([0, 1, 0, 0]);
    expect(table.scope()).toEqual({ ...turn, turnSequence: turn.turnSequence + 1, seat: 2 });
    expect(table.match.step).toBe('ask');
    table.session.expectReject(
      { type: 'forehead.turn.pass', ...turn },
      FOREHEAD_REASONS.turn,
      'u1',
    );
  });

  it('resolves guess against skip and against removal by arrival', () => {
    const guessFirst = startTable();
    guessFirst.ask(false);
    const skip = { type: 'forehead.turn.skip', ...guessFirst.scope() } as const;
    guessFirst.miss();
    guessFirst.session.expectReject(skip, FOREHEAD_REASONS.skipTarget);

    const skipFirst = startTable();
    const seat = skipFirst.currentSeat;
    skipFirst.ask(false);
    const lateGuess = {
      type: 'forehead.turn.guess',
      ...skipFirst.scope(),
      cardId: skipFirst.match.players[seat]!.answerId,
    } as const;
    skipFirst.skip();
    // Right or wrong, a guess that arrives after the skip is not one.
    skipFirst.session.expectReject(lateGuess, FOREHEAD_REASONS.turn, skipFirst.seatUser(seat));
    expect(skipFirst.match.players[seat]).toMatchObject({ solvedLap: null, wrongIds: [] });
    expect(skipFirst.penalties[seat]).toBe(0);

    const removeFirst = startTable();
    removeFirst.idleTo(1);
    removeFirst.ask(false);
    const guess = {
      type: 'forehead.turn.guess',
      ...removeFirst.scope(),
      cardId: removeFirst.match.players[1]!.answerId,
    } as const;
    removeFirst.remove(1);
    removeFirst.session.expectReject(guess, REASON_NOT_SEATED, 'u1');

    const solvedFirst = startTable();
    solvedFirst.idleTo(1);
    solvedFirst.turn(SOLVE);
    solvedFirst.remove(1);
    expect(statusOf(solvedFirst.match, 1)).toBe('solved');
  });

  it('skips the confirmed seat and turn only, for the host only', () => {
    const table = startTable();
    const skip = { type: 'forehead.turn.skip', ...table.scope() } as const;
    table.session.expectReject(skip, REASON_NOT_HOST, 'u1');
    table.session.expectReject({ ...skip, seat: (skip.seat + 1) % 4 }, FOREHEAD_REASONS.skipTarget);
    table.session.expectReject({ ...skip, turnSequence: 2 }, FOREHEAD_REASONS.skipTarget);
    table.session.expectReject({ ...skip, gameSequence: 2 }, FOREHEAD_REASONS.phase);
    table.skip();
    table.session.expectReject(skip, FOREHEAD_REASONS.skipTarget);
    table.restart();
    table.session.expectReject(skip, FOREHEAD_REASONS.phase);
  });

  it('rejects commands of an earlier game after a restart and a new deal', () => {
    const table = startTable();
    const seat = table.currentSeat;
    const [userId] = table.actorOf(seat);
    const oldTurn = table.scope();
    const oldGame = { gameSequence: 1, expectedPhase: 'playing' } as const;
    const oldRestart = { type: 'forehead.game.restart', ...oldGame } as const;
    table.restart();
    table.session.expectReject(oldRestart, FOREHEAD_REASONS.phase);
    table.begin();
    expect(table.state.gameSequence).toBe(2);
    for (const command of [
      { type: 'forehead.turn.ask', ...oldTurn, asked: true },
      { type: 'forehead.turn.pass', ...oldTurn },
      { type: 'forehead.turn.guess', ...oldTurn, cardId: 'A01' },
    ] as const) {
      table.session.expectReject(command, FOREHEAD_REASONS.turn, userId);
    }
    table.session.expectReject({ type: 'forehead.turn.skip', ...oldTurn }, FOREHEAD_REASONS.phase);
    table.session.expectReject(oldRestart, FOREHEAD_REASONS.phase);
    table.session.expectReject(
      { type: 'forehead.marks.set', ...oldGame, seat, excludedIds: [] },
      FOREHEAD_REASONS.phase,
      userId,
    );
    table.session.expectReject(
      { type: 'forehead.player.remove', ...oldGame, seat: 1, expectedUserId: 'u1' },
      FOREHEAD_REASONS.phase,
    );
  });
});

describe('Forehead removal', () => {
  it('removes a waiting seat without touching the turn, and the acting seat with a new turn', () => {
    const table = startTable();
    table.idleTo(1);
    table.ask(true);
    const before = table.match;
    table.remove(3);
    expect(table.state.roster[3]).toBeUndefined();
    expect(statusOf(table.match, 3)).toBe('exited');
    // Seat 1 is still in the middle of its turn, with its guess to come.
    expect(table.match).toMatchObject({
      cursor: before.cursor,
      turnSequence: before.turnSequence,
      step: 'guess',
    });
    table.remove(1);
    expect(table.currentSeat).toBe(2);
    expect(table.match).toMatchObject({ turnSequence: before.turnSequence + 1, step: 'ask' });
    expect(table.penalties).toEqual([0, 1, 0, 0]);
    // The emptied seat stays closed until the next lobby.
    table.session.expectReject(
      { type: 'room.seat.take', seat: 1, profile: { displayName: 'P1' } },
      FOREHEAD_REASONS.phase,
      'u1',
    );
    table.restart();
    table.send({ type: 'room.seat.take', seat: 1, profile: { displayName: 'P1' } }, 'u1');
    expect(table.state.roster[1]).toBeDefined();
  });

  it('checks host, game, occupant and target of a removal', () => {
    const table = startTable({ humans: 3 });
    const remove = {
      type: 'forehead.player.remove',
      gameSequence: 1,
      expectedPhase: 'playing',
      seat: 1,
      expectedUserId: 'u1',
    } as const;
    table.session.expectReject(remove, REASON_NOT_HOST, 'u2');
    table.session.expectReject(remove, REASON_CONTROLLED_SEAT_NOT_ALLOWED, 'host', 3);
    table.session.expectReject({ ...remove, gameSequence: 2 }, FOREHEAD_REASONS.phase);
    // The seat is no longer held by whoever the host confirmed.
    table.session.expectReject({ ...remove, expectedUserId: 'u2' }, FOREHEAD_REASONS.removeTarget);
    table.session.expectReject({ ...remove, expectedUserId: null }, FOREHEAD_REASONS.removeTarget);
    table.session.expectReject({ ...remove, seat: 3 }, FOREHEAD_REASONS.removeTarget);
    table.session.expectReject(
      { ...remove, seat: 0, expectedUserId: 'host' },
      FOREHEAD_REASONS.removeSelf,
    );
    table.remove(3, null);
    table.remove(1);
    table.session.expectReject(remove, REASON_SEAT_EMPTY);
  });

  it('removes from a running game only: the lobby and a finished game refuse it', () => {
    const table = createTable({ config: { numberOfPlayers: 2 } });
    const remove = {
      type: 'forehead.player.remove',
      expectedPhase: 'playing',
      seat: 1,
      expectedUserId: 'u1',
    } as const;
    table.session.expectReject({ ...remove, gameSequence: 0 }, FOREHEAD_REASONS.phase);
    table.begin();
    table.turn(SOLVE);
    table.turn(SOLVE);
    table.session.expectReject({ ...remove, gameSequence: 1 }, FOREHEAD_REASONS.phase);
    // After a game the way out of a seat is the lobby: restart, then the room's own kick.
    table.restart();
    table.session.expectReject({ ...remove, gameSequence: 1 }, FOREHEAD_REASONS.phase);
    table.send({ type: 'room.seat.kick', seat: 1 });
    expect(Object.keys(table.state.roster)).toEqual(['0']);
  });

  it('keeps the game going for a playing host who is the only one left', () => {
    const table = startTable({ config: { numberOfPlayers: 3 } });
    table.remove(1);
    table.remove(2);
    expect(table.currentSeat).toBe(0);
    table.turn({ asked: true, guess: 'none' });
    expect(table.currentSeat).toBe(0);
    expect(table.match.step).toBe('ask');
    table.turn({ asked: false, guess: 'right' });
    expect(endedResult(table.state).rows.map((row) => [row.rank, row.isRemoved])).toEqual([
      [1, false],
      [null, true],
      [null, true],
    ]);
  });

  it('returns to the lobby without a result once a managing host removed everyone unsolved', () => {
    const table = startTable({ config: { numberOfPlayers: 3 }, isHostSeated: false });
    // A wrong guess is on record; without a solver it makes no result.
    table.turn({ asked: true, guess: 'wrong' });
    table.remove(0);
    table.remove(1);
    expect(table.state.phase.kind).toBe('playing');
    table.remove(2);
    expect(table.state.phase).toEqual({ kind: 'lobby', endedWithoutSolver: true });
    expect(table.state.roster).toEqual({});
    expect(table.session.effects).toEqual([]);
    expect(table.state.xpSettled).toBe(false);
    // The notice belongs to that game alone: the next one that is reset leaves none.
    for (const seat of [0, 1, 2]) {
      table.send(
        { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
        table.seatUser(seat),
      );
    }
    table.begin();
    table.restart();
    expect(table.state.phase).toEqual({ kind: 'lobby', endedWithoutSolver: false });
  });
});

describe('Forehead crossed-out cards', () => {
  const marksOf = (match: ForeheadMatch) => match.players.map((player) => player.excludedIds);

  it('replaces a seat’s whole list at any moment, in the order sent, at no cost and without a turn', () => {
    const table = startTableAt(0);
    const [first, second, third] = table.distractorsOf(2);
    table.marks(2, [first!, second!]);
    expect(marksOf(table.match)).toEqual([[], [], [first, second], []]);
    table.marks(2, [third!, first!]);
    expect(marksOf(table.match)).toEqual([[], [], [third, first], []]);
    // The acting seat keeps its notes at either step of its own turn too.
    table.marks(0, table.distractorsOf(0).slice(0, 3));
    table.ask(true);
    table.marks(0, table.distractorsOf(0).slice(0, 1));
    table.marks(2, []);
    expect(marksOf(table.match)).toEqual([[table.distractorsOf(0)[0]], [], [], []]);
    expect(table.penalties).toEqual([1, 0, 0, 0]);
    expect(table.currentSeat).toBe(0);
    expect(table.match).toMatchObject({ turnSequence: 1, step: 'guess' });
  });

  it('takes a test seat’s marks from the host who controls it', () => {
    const table = startTable({ humans: 2 });
    const [card] = table.distractorsOf(2);
    table.marks(2, [card!]);
    expect(marksOf(table.match)).toEqual([[], [], [card], []]);
  });

  it('refuses marks for another seat, from outside the table, for another game and outside a game', () => {
    const table = createTable({ humans: 3 });
    const marks = {
      type: 'forehead.marks.set',
      expectedPhase: 'playing',
      seat: 1,
      excludedIds: [],
    } as const;
    table.session.expectReject({ ...marks, gameSequence: 0 }, FOREHEAD_REASONS.phase, 'u1');
    table.fillBots();
    table.begin();
    const current = { ...marks, gameSequence: 1 } as const;
    // Neither another player nor the host writes a human seat's notes.
    table.session.expectReject(current, FOREHEAD_REASONS.phase, 'u2');
    table.session.expectReject(current, FOREHEAD_REASONS.phase, 'host');
    table.session.expectReject(current, REASON_CONTROLLED_SEAT_NOT_BOT, 'host', 1);
    table.session.expectReject(current, REASON_NOT_SEATED, 'outsider');
    // A test seat's notes are the host's to write, and only while controlling that very seat.
    table.session.expectReject({ ...current, seat: 3 }, REASON_NOT_HOST, 'u1', 3);
    table.session.expectReject({ ...current, seat: 3 }, FOREHEAD_REASONS.phase, 'host');
    table.session.expectReject({ ...current, seat: 1 }, FOREHEAD_REASONS.phase, 'host', 3);
    table.session.expectReject({ ...marks, gameSequence: 2 }, FOREHEAD_REASONS.phase, 'u1');
    expect(marksOf(table.match)).toEqual([[], [], [], []]);
    for (let seat = 0; seat < 4; seat += 1) table.turn(SOLVE);
    table.session.expectReject(current, FOREHEAD_REASONS.phase, 'u1');
  });

  it('refuses a seat that has solved, and a seat that has left the table', () => {
    const table = startTable({ humans: 3 });
    const marks = {
      type: 'forehead.marks.set',
      gameSequence: 1,
      expectedPhase: 'playing',
    } as const;
    table.idleTo(1);
    table.marks(1, table.distractorsOf(1).slice(0, 2));
    table.turn(SOLVE);
    // A solved seat keeps what it had crossed out and can no longer change it.
    table.session.expectReject(
      { ...marks, seat: 1, excludedIds: [] },
      FOREHEAD_REASONS.finished,
      'u1',
    );
    expect(table.match.players[1]!.excludedIds).toHaveLength(2);
    // A removed seat has nobody left to act for it, human or test seat.
    table.remove(2);
    table.session.expectReject({ ...marks, seat: 2, excludedIds: [] }, REASON_NOT_SEATED, 'u2');
    table.remove(3, null);
    table.session.expectReject(
      { ...marks, seat: 3, excludedIds: [] },
      REASON_CONTROLLED_SEAT_NOT_BOT,
      'host',
      3,
    );
  });

  it('refuses a repeated card and any card outside the seat’s own, with the one card reason', () => {
    const table = startTable();
    const [card] = table.distractorsOf(1);
    const marks = {
      type: 'forehead.marks.set',
      gameSequence: 1,
      expectedPhase: 'playing',
      seat: 1,
    } as const;
    for (const excludedIds of [
      [card!, card!],
      [card!, table.match.players[2]!.answerId],
      [card!, 'I01'],
      ['nope'],
    ]) {
      table.session.expectReject({ ...marks, excludedIds }, FOREHEAD_REASONS.card, 'u1');
    }
    expect(table.match.players[1]!.excludedIds).toEqual([]);
  });

  it('crosses out the seat’s own card like any other, so a refusal can never point at it', () => {
    const table = startTable();
    const { answerId, candidateIds } = table.match.players[1]!;
    table.marks(1, [answerId]);
    expect(table.match.players[1]!.excludedIds).toEqual([answerId]);
    // All 24 at once: nothing in front of the seat is special.
    table.marks(1, candidateIds);
    expect(table.match.players[1]!.excludedIds).toEqual(candidateIds);
  });

  it('checks a controlled test seat against the 25 cards its shielded panel shows', () => {
    const table = startTable({ config: { numberOfPlayers: 3 }, humans: 2 });
    const [host, human, bot] = table.match.players;
    // The bot's own 24 never reach the host: what it may cross out is the host's 24 and its own card.
    const panel = [...host!.candidateIds, bot!.answerId];
    table.marks(2, panel);
    expect(table.match.players[2]!.excludedIds).toEqual(panel);
    expect(panel).toHaveLength(25);
    const marks = {
      type: 'forehead.marks.set',
      gameSequence: 1,
      expectedPhase: 'playing',
    } as const;
    // The third identity lies in no panel of this pair.
    table.session.expectReject(
      { ...marks, seat: 2, excludedIds: [human!.answerId] },
      FOREHEAD_REASONS.card,
      'host',
      2,
    );
    // The host's own seat stays at its own 24: the bot's card is not among them.
    table.session.expectReject(
      { ...marks, seat: 0, excludedIds: [bot!.answerId] },
      FOREHEAD_REASONS.card,
      'host',
    );
  });

  it('checks a test seat against its own 24 cards when the host only manages', () => {
    const table = startTable({ config: { numberOfPlayers: 3 }, humans: 2, isHostSeated: false });
    const [first, , bot] = table.match.players;
    table.marks(2, bot!.candidateIds);
    expect(table.match.players[2]!.excludedIds).toEqual(bot!.candidateIds);
    table.session.expectReject(
      {
        type: 'forehead.marks.set',
        gameSequence: 1,
        expectedPhase: 'playing',
        seat: 2,
        excludedIds: [first!.answerId],
      },
      FOREHEAD_REASONS.card,
      'host',
      2,
    );
  });

  it('drops cards already guessed wrong and commits nothing for a list that did not change', () => {
    const table = startTableAt(1);
    table.ask(false);
    const wrong = table.miss();
    const [first, second] = table.distractorsOf(1).filter((cardId) => cardId !== wrong);
    table.marks(1, [first!, wrong, second!]);
    expect(table.match.players[1]).toMatchObject({
      wrongIds: [wrong],
      excludedIds: [first, second],
    });
    const marks = {
      type: 'forehead.marks.set',
      gameSequence: 1,
      expectedPhase: 'playing',
      seat: 1,
    } as const;
    const eventsOf = (excludedIds: readonly string[]) => {
      const decision = table.session.decide({ ...marks, excludedIds }, 'u1');
      if (decision.kind !== 'commit') throw new Error(`Rejected: ${decision.reason}`);
      return decision.events;
    };
    // The same list, with or without the locked card the seat's screen may still send.
    expect(eventsOf([first!, second!])).toEqual([]);
    expect(eventsOf([wrong, first!, second!])).toEqual([]);
    // Another order is another list.
    expect(eventsOf([second!, first!])).toEqual([
      { type: 'forehead.marks.changed', seat: 1, excludedIds: [second, first] },
    ]);
    // A seat with nothing crossed out restores nothing.
    const untouched = table.session.decide({ ...marks, seat: 2, excludedIds: [] }, 'u2');
    expect(untouched).toMatchObject({ kind: 'commit', events: [] });
  });

  it('takes a guessed card out of the marks, wrong or right, and leaves the others', () => {
    const table = startTableAt(1);
    const { answerId } = table.match.players[1]!;
    const [first, second] = table.distractorsOf(1);
    table.marks(1, [first!, answerId, second!]);
    // Crossed out or not, the card can be guessed: wrong, it moves to the locked cards.
    table.ask(false);
    table.guess(first!);
    expect(table.match.players[1]).toMatchObject({
      wrongIds: [first],
      excludedIds: [answerId, second],
    });
    table.idleTo(1);
    table.ask(false);
    table.guess(answerId);
    expect(statusOf(table.match, 1)).toBe('solved');
    expect(table.match.players[1]).toMatchObject({ wrongIds: [first], excludedIds: [second] });
  });

  it('leaves the phase revision where it is, unlike every other accepted change', () => {
    const table = startTableAt(1, { config: { numberOfPlayers: 3 } });
    const revision = () => table.state.phaseRevision;
    const dealt = revision();
    const [card, other] = table.distractorsOf(2);
    table.marks(2, [card!]);
    table.marks(1, table.distractorsOf(1).slice(0, 4));
    table.marks(2, [card!, other!]);
    table.marks(2, []);
    expect(revision()).toBe(dealt);
    for (const change of [
      () => table.ask(true),
      () => table.miss(),
      () => table.ask(false),
      () => table.pass(),
      () => table.skip(),
      () => table.remove(2),
      () => table.ask(false),
      () => table.solve(),
      () => table.send({ type: 'room.profile.update', profile: { displayName: '房主' } }),
      () => table.restart(),
      () => table.send({ type: 'room.seat.take', seat: 2, profile: { displayName: 'P2' } }, 'u2'),
      () =>
        table.send({
          type: 'forehead.config.update',
          gameSequence: 1,
          expectedPhase: 'lobby',
          config: { numberOfPlayers: 3, themes: ['jobs'] },
        }),
      () => table.begin(),
      () => table.turn(SOLVE),
      () => table.turn(SOLVE),
      () => table.turn(SOLVE),
    ]) {
      const before = revision();
      change();
      expect(revision()).toBeGreaterThan(before);
    }
    expect(table.state.phase.kind).toBe('ended');
  });
});

describe('Forehead result', () => {
  const ASK: TurnPlay = { asked: true, guess: 'none' };
  const ASK_MISS: TurnPlay = { asked: true, guess: 'wrong' };
  const ASK_SOLVE: TurnPlay = { asked: true, guess: 'right' };

  /** Plays the design's scoring table: 3+0, 2+1 and 4+2 solved, 1+0 taken out by the host. */
  function playScoringTable() {
    const table = startTable({ config: { themes: ['animals', 'objects', 'jobs'] } });
    // What each seat does in its turns, one after the other.
    const plan = [
      [ASK, ASK, ASK_SOLVE],
      [ASK_MISS, ASK_SOLVE],
      [ASK, ASK_MISS, ASK_MISS, ASK_SOLVE],
      [ASK, 'removed'],
    ] as const;
    const turnsTaken = [0, 0, 0, 0];
    while (table.state.phase.kind === 'playing') {
      const seat = table.currentSeat;
      const taken = turnsTaken[seat]!;
      turnsTaken[seat] = taken + 1;
      const move = plan[seat]![taken]!;
      if (move === 'removed') table.remove(seat);
      else table.turn(move);
    }
    return table;
  }

  it('ranks the scoring table 1, 1, 3 by questions plus wrong guesses and leaves the removed seat unranked', () => {
    const table = playScoringTable();
    const { rows, themes } = endedResult(table.state);
    expect(themes).toEqual(['animals', 'objects', 'jobs']);
    expect(rows.map((row) => [row.askCount, row.wrongCount, row.rank])).toEqual([
      [3, 0, 1],
      [2, 1, 1],
      [4, 2, 3],
      [1, 0, null],
    ]);
    expect(rows.map(getForeheadSeatStatus)).toEqual(['solved', 'solved', 'solved', 'exited']);
    expect(getForeheadLifecycle(table.state)).toBe('ended');
  });

  it('ranks by the total alone: a question weighs what a wrong guess does, and a free solve beats both', () => {
    const table = startTableAt(0, { config: { numberOfPlayers: 3 } });
    table.turn(ASK_SOLVE);
    table.turn({ asked: false, guess: 'wrong' });
    table.turn(SOLVE);
    table.turn(SOLVE);
    expect(
      endedResult(table.state).rows.map((row) => [row.askCount, row.wrongCount, row.rank]),
    ).toEqual([
      [1, 0, 2],
      [0, 1, 2],
      [0, 0, 1],
    ]);
  });

  it('ranks everyone first when all solve at the same cost, and one solver alone first', () => {
    const even = startTable();
    for (let seat = 0; seat < 4; seat += 1) even.turn(SOLVE);
    expect(
      endedResult(even.state).rows.map((row) => [row.askCount, row.wrongCount, row.rank]),
    ).toEqual(Array.from({ length: 4 }, () => [0, 0, 1]));

    const alone = startTable();
    alone.idleTo(0);
    alone.turn(ASK_SOLVE);
    for (const seat of [1, 2, 3]) alone.remove(seat);
    expect(endedResult(alone.state).rows.map((row) => row.rank)).toEqual([1, null, null, null]);
  });

  it('freezes the result: a finished game takes no removal, no turn and no marks', () => {
    const table = playScoringTable();
    const before = table.state;
    const game = { gameSequence: 1, expectedPhase: 'playing' } as const;
    table.session.expectReject(
      { type: 'forehead.player.remove', ...game, seat: 1, expectedUserId: 'u1' },
      FOREHEAD_REASONS.phase,
    );
    table.session.expectReject(
      { type: 'forehead.marks.set', ...game, seat: 1, excludedIds: [] },
      FOREHEAD_REASONS.phase,
      'u1',
    );
    const turn = { gameSequence: 1, turnSequence: 1, seat: 0 } as const;
    for (const command of [
      { type: 'forehead.turn.ask', ...turn, asked: true },
      { type: 'forehead.turn.guess', ...turn, cardId: 'A01' },
      { type: 'forehead.turn.pass', ...turn },
    ] as const) {
      table.session.expectReject(command, FOREHEAD_REASONS.turn);
    }
    table.session.expectReject({ type: 'forehead.turn.skip', ...turn }, FOREHEAD_REASONS.phase);
    expect(table.state).toBe(before);
    table.restart();
    expect(table.state.phase).toEqual({ kind: 'lobby', endedWithoutSolver: false });
    // Seat 3 was taken out during the game; the others kept their seats through the result.
    expect(Object.keys(table.state.roster)).toEqual(['0', '1', '2']);
    expect(table.session.effects).toHaveLength(1);
  });

  it('ends by a removal when the last guessing seat is taken out', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.idleTo(0);
    table.turn(SOLVE);
    table.remove(1);
    expect(endedResult(table.state).rows.map((row) => [row.rank, row.isRemoved])).toEqual([
      [1, false],
      [null, true],
    ]);
  });
});

describe('Forehead settlement facts', () => {
  it('records every human seat and rewards only seats with an accepted guess', () => {
    const table = startTableAt(0);
    table.session.setNow(9_000);
    table.turn({ asked: true, guess: 'right' }); // seat 0: solved in its first turn, one question
    table.turn({ asked: true, guess: 'wrong' }); // seat 1: one question, one rejected guess
    table.turn({ asked: true, guess: 'none' }); // seat 2: asked, never guessed
    table.turn(FREE); // seat 3: neither
    table.remove(2); // seat 2: taken out while it waits
    table.ask(true);
    table.remove(1); // seat 1: taken out in its second turn, the second question already asked
    table.turn(SOLVE); // seat 3: solves last, without ever asking
    const effects = table.session.effects;
    expect(effects).toHaveLength(1);
    const { payload } = effects[0]!;
    const cards = endedResult(table.state).rows.map((row) => row.cardId);
    const unranked = { team: null, outcome: null, score: null };
    expect(payload).toEqual({
      roundId: 'forehead:game:1',
      completedAt: 9_000,
      completionVersion: 2,
      participantUserIds: ['host', 'u1', 'u3'],
      stats: [
        { userId: 'host', gamesPlayed: 1, solved: 1, wins: 0, asks: 1, mistakes: 0 },
        { userId: 'u1', gamesPlayed: 1, solved: 0, wins: 0, asks: 2, mistakes: 1 },
        { userId: 'u3', gamesPlayed: 1, solved: 1, wins: 1, asks: 0, mistakes: 0 },
      ],
      history: {
        practice: false,
        players: [
          {
            ...unranked,
            userId: 'host',
            seat: 0,
            role: cards[0],
            outcome: 'loss',
            details: { solved: 1, wins: 0, asks: 1, mistakes: 0, penalty: 1, rank: 2 },
          },
          {
            ...unranked,
            userId: 'u1',
            seat: 1,
            role: cards[1],
            details: { solved: 0, wins: 0, asks: 2, mistakes: 1, penalty: 3, exited: 1 },
          },
          {
            ...unranked,
            userId: 'u2',
            seat: 2,
            role: cards[2],
            details: { solved: 0, wins: 0, asks: 1, mistakes: 0, penalty: 1, exited: 1 },
          },
          {
            ...unranked,
            userId: 'u3',
            seat: 3,
            role: cards[3],
            outcome: 'win',
            details: { solved: 1, wins: 1, asks: 0, mistakes: 0, penalty: 0, rank: 1 },
          },
        ],
      },
    });
    // The fact is one the Worker's own contract accepts.
    expect(foreheadCompletionPayloadSchema.parse(payload)).toEqual(payload);
  });

  it('counts a seat the host removed after its guess, wrong or right', () => {
    const table = startTableAt(1);
    table.turn({ asked: false, guess: 'wrong' });
    table.remove(1);
    table.turn(SOLVE); // seat 2
    table.remove(2);
    table.turn(SOLVE); // seat 3
    table.turn(SOLVE); // seat 0
    const [effect] = table.session.effects;
    expect(effect!.payload).toMatchObject({
      participantUserIds: ['host', 'u1', 'u2', 'u3'],
      stats: [
        { userId: 'host', gamesPlayed: 1, solved: 1 },
        { userId: 'u1', gamesPlayed: 1, solved: 0, wins: 0, mistakes: 1 },
        { userId: 'u2', gamesPlayed: 1, solved: 1, mistakes: 0 },
        { userId: 'u3', gamesPlayed: 1, solved: 1 },
      ],
    });
    const finishes = effect!.payload.history!.players.map(({ userId, details }) => [
      userId,
      details!.rank ?? null,
      details!.exited ?? 0,
    ]);
    // A solved seat keeps its rank; leaving afterwards is not how it finished.
    expect(finishes).toEqual([
      ['host', 1, 0],
      ['u1', null, 1],
      ['u2', 1, 0],
      ['u3', 1, 0],
    ]);
  });

  it('settles a two-human game and each new game under its own round id', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.turn(SOLVE);
    table.turn(SOLVE);
    table.restart();
    table.begin();
    table.turn(SOLVE);
    table.turn(SOLVE);
    expect(table.session.effects.map((effect) => effect.payload.roundId)).toEqual([
      'forehead:game:1',
      'forehead:game:2',
    ]);
  });

  it('settles nothing for a game that started with a test seat, even after its removal', () => {
    const table = startTable({ humans: 3 });
    table.remove(3, null);
    for (let seat = 0; seat < 3; seat += 1) table.turn(SOLVE);
    expect(endedResult(table.state).rows.map((row) => row.rank)).toEqual([1, 1, 1, null]);
    expect(table.session.effects).toEqual([]);
  });

  it('settles normally when a test seat only sat in the lobby', () => {
    const table = createTable({ config: { numberOfPlayers: 2 }, humans: 1 });
    table.fillBots();
    table.send({ type: 'room.seat.kick', seat: 1 });
    table.send({ type: 'room.seat.take', seat: 1, profile: { displayName: 'P1' } }, 'u1');
    table.begin();
    table.turn(SOLVE);
    table.turn(SOLVE);
    expect(table.session.effects).toHaveLength(1);
  });

  it('settles nothing when the host restarts a running game', () => {
    const table = startTable();
    table.turn(SOLVE);
    table.restart();
    expect(table.session.effects).toEqual([]);
    expect(foreheadEngine.getLifecycle(table.state)).toBe('setup');
  });
});
