/** Forehead rules through commands: acceptance A1, C1–C3, D1, D2, E1, F1 and F2. */

import { describe, expect, it } from 'vitest';

import {
  REASON_CONTROLLED_SEAT_NOT_ALLOWED,
  REASON_CONTROLLED_SEAT_NOT_BOT,
  REASON_NOT_HOST,
  REASON_NOT_SEATED,
  REASON_SEAT_EMPTY,
} from '../../../platform/protocol/reasons';
import { FOREHEAD_REASONS } from '../domain/decision';
import { getForeheadPenalty, getForeheadSeatStatus } from '../domain/progress';
import { foreheadEngine, getForeheadLifecycle } from '../engine';
import { DEFAULT_FOREHEAD_CONFIG, type ForeheadState } from '../state/types';
import { createTable, endedResult, playingMatch, startTable, startTableAt } from './table';

const penaltyOf = (state: ForeheadState, seat: number) => {
  const player = playingMatch(state).players[seat]!;
  return getForeheadPenalty(player.askCount, player.wrongIds.length);
};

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
      themes: ['animals'],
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

  it('deals from the packs the host picks at the start and keeps them as the room’s choice', () => {
    const table = createTable({ config: { numberOfPlayers: 8 } });
    const begin = { type: 'forehead.game.begin', gameSequence: 0, expectedPhase: 'lobby' } as const;
    for (const themes of [[], ['jobs', 'animals'], ['jobs', 'jobs']] as const) {
      table.session.expectReject({ ...begin, themes }, FOREHEAD_REASONS.config);
    }
    table.send({ ...begin, themes: ['objects', 'jobs'] });
    expect(table.state.config).toEqual({ numberOfPlayers: 8, themes: ['objects', 'jobs'] });
    expect(table.match.themes).toEqual(['objects', 'jobs']);
    const packs = table.match.players.flatMap(({ candidateIds }) => candidateIds);
    expect([...new Set(packs.map((id) => id.slice(0, 1)))].sort()).toEqual(['I', 'J']);
    // The next game starts from the same choice.
    table.restart();
    expect(table.state.config.themes).toEqual(['objects', 'jobs']);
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
    table.restart();
    // The table stays as it was; the deal is gone and nobody is told the game had no solver.
    expect(table.state).toMatchObject({
      gameSequence: 1,
      roster,
      config,
      phase: { kind: 'lobby', endedWithoutSolver: false },
    });
  });

  it('returns an ended game to preparation without another settlement', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.solve();
    table.solve();
    expect(table.session.effects).toHaveLength(1);
    const restart = {
      type: 'forehead.game.restart',
      gameSequence: 1,
      expectedPhase: 'ended',
    } as const;
    table.session.expectReject(restart, REASON_NOT_HOST, 'u1');
    // A question asked while the game still ran cannot answer for the finished one.
    table.session.expectReject({ ...restart, expectedPhase: 'playing' }, FOREHEAD_REASONS.phase);
    table.restart();
    expect(table.state.phase).toEqual({ kind: 'lobby', endedWithoutSolver: false });
    expect(table.session.effects).toHaveLength(1);
  });
});

describe('Forehead turn costs', () => {
  const costs = (state: ForeheadState) =>
    playingMatch(state).players.map((player) => penaltyOf(state, player.seat));

  it.each([
    ['solve', 1, 'solved'],
    ['miss', 2, 'active'],
    ['pass', 1, 'active'],
    ['skip', 1, 'active'],
  ] as const)('a turn that ends with %s', (action, cost, status) => {
    const table = startTableAt(1);
    const { turnSequence } = table.match;
    // The turn costs its seat 1 the moment it starts, before the seat does anything.
    expect(costs(table.state)).toEqual([0, 1, 0, 0]);
    table[action]();
    expect(getForeheadSeatStatus(table.match.players[1]!)).toBe(status);
    expect(table.currentSeat).toBe(2);
    expect(table.match.turnSequence).toBe(turnSequence + 1);
    // The next seat is charged for its own turn at the same time, and nobody else.
    expect(costs(table.state)).toEqual([0, cost, 1, 0]);
  });

  it.each(['surrender', 'remove'] as const)(
    'keeps the charge of a turn that ends by a %s, and charges a waiting seat nothing for it',
    (action) => {
      const table = startTableAt(1);
      table[action](1);
      expect(costs(table.state)).toEqual([0, 1, 1, 0]);
      table[action](3);
      expect(costs(table.state)).toEqual([0, 1, 1, 0]);
      expect(table.currentSeat).toBe(2);
    },
  );

  it('charges one question for every turn, lap after lap', () => {
    const table = startTableAt(0);
    for (let turn = 0; turn < 10; turn += 1) table.pass();
    expect(table.match.lap).toBe(3);
    expect(costs(table.state)).toEqual([3, 3, 3, 2]);
  });

  it('charges nobody when the game is over with that action', () => {
    const table = startTableAt(0, { config: { numberOfPlayers: 2 } });
    table.pass();
    table.solve();
    // Only seat 0 is left: a new turn, a new charge.
    expect(costs(table.state)).toEqual([2, 1]);
    table.solve();
    expect(endedResult(table.state).rows.map((row) => row.askCount)).toEqual([2, 1]);
  });

  it('ends one turn for a button pressed twice, without a second charge', () => {
    const table = startTableAt(0);
    const pass = { type: 'forehead.turn.pass', ...table.scope() } as const;
    table.pass();
    const before = costs(table.state);
    table.session.expectReject(pass, FOREHEAD_REASONS.turn, 'host');
    expect(costs(table.state)).toEqual(before);
  });

  it('refuses every unavailable card with one reason and never charges for it', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    const seat = table.currentSeat;
    const wrong = table.miss();
    table.pass();
    expect(table.currentSeat).toBe(seat);
    const [userId] = table.actorOf(seat);
    const otherAnswer = table.match.players[1 - seat]!.answerId;
    for (const cardId of [wrong, otherAnswer, 'I01', 'nope']) {
      table.session.expectReject(
        { type: 'forehead.turn.guess', ...table.scope(), cardId },
        FOREHEAD_REASONS.card,
        userId,
      );
    }
    // Two turns and the one wrong card.
    expect(penaltyOf(table.state, seat)).toBe(3);
  });

  it('lets a seat miss all 23 distractors and still solve with the last card', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    const seat = table.currentSeat;
    for (let miss = 0; miss < 23; miss += 1) {
      table.miss();
      table.pass();
    }
    table.solve();
    // 23 wrong cards, and 24 turns to guess in.
    expect(penaltyOf(table.state, seat)).toBe(23 + 24);
    expect(getForeheadSeatStatus(table.match.players[seat]!)).toBe('solved');
  });
});

describe('Forehead turn ring', () => {
  it('starts a lap at the drawn first seat, without a lap limit or a growing state', () => {
    const table = startTableAt(2);
    expect(table.match.order).toEqual([2, 3, 0, 1]);
    const laps: number[] = [];
    for (let turn = 0; turn < 28; turn += 1) {
      laps.push(table.match.lap);
      table.pass();
    }
    expect(laps).toEqual(Array.from({ length: 28 }, (_, turn) => 1 + Math.floor(turn / 4)));
    expect(table.match.lap).toBe(8);
    const size = JSON.stringify(table.state).length;
    for (let turn = 0; turn < 40; turn += 1) table.pass();
    expect(JSON.stringify(table.state).length - size).toBeLessThan(8);
  });

  it('adds a lap when passing the start although its seat has already solved', () => {
    // The design's own example: ring 3, 4, 1, 2; seats 3 and 4 solved; seat 2 passes to seat 1.
    const table = startTableAt(2);
    table.solve();
    table.solve();
    expect([table.currentSeat, table.match.lap]).toEqual([0, 1]);
    table.pass();
    expect([table.currentSeat, table.match.lap]).toEqual([1, 1]);
    table.pass();
    expect([table.currentSeat, table.match.lap]).toEqual([0, 2]);
  });

  it('gives the last guessing seat a new turn every time and rejects its old commands', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.solve();
    const seat = table.currentSeat;
    const [userId] = table.actorOf(seat);
    const stale = table.scope();
    const { lap } = table.match;
    table.pass();
    expect(table.currentSeat).toBe(seat);
    expect(table.match.turnSequence).toBe(stale.turnSequence + 1);
    expect(table.match.lap).toBe(lap + 1);
    for (const command of [
      { type: 'forehead.turn.pass', ...stale },
      {
        type: 'forehead.turn.guess',
        ...stale,
        cardId: table.match.players[seat]!.answerId,
      },
    ] as const) {
      table.session.expectReject(command, FOREHEAD_REASONS.turn, userId);
    }
  });
});

describe('Forehead turn ownership and races', () => {
  it('accepts turn actions from the acting player only', () => {
    const table = startTable({ humans: 3 });
    table.passTo(1);
    const pass = { type: 'forehead.turn.pass', ...table.scope() } as const;
    table.session.expectReject(pass, FOREHEAD_REASONS.notYourTurn, 'u2');
    table.session.expectReject(pass, FOREHEAD_REASONS.notYourTurn, 'host', 3);
    table.session.expectReject(pass, REASON_CONTROLLED_SEAT_NOT_BOT, 'host', 1);
    table.session.expectReject(pass, REASON_NOT_HOST, 'u2', 3);
    table.session.expectReject(pass, REASON_NOT_SEATED, 'outsider');
    table.session.expectReject({ ...pass, seat: 2 }, FOREHEAD_REASONS.turn, 'u1');
    table.session.expectReject({ ...pass, gameSequence: 9 }, FOREHEAD_REASONS.turn, 'u1');
  });

  it('resolves pass against skip by arrival, one turn and one charge either way', () => {
    const passFirst = startTableAt(1);
    const skip = { type: 'forehead.turn.skip', ...passFirst.scope() } as const;
    passFirst.pass();
    passFirst.session.expectReject(skip, FOREHEAD_REASONS.skipTarget);

    const skipFirst = startTableAt(1);
    const pass = { type: 'forehead.turn.pass', ...skipFirst.scope() } as const;
    skipFirst.skip();
    skipFirst.session.expectReject(pass, FOREHEAD_REASONS.turn, 'u1');

    for (const { state } of [passFirst, skipFirst]) {
      expect(playingMatch(state).players.map((player) => player.askCount)).toEqual([0, 1, 1, 0]);
    }
  });

  it('resolves guess against skip and against removal by arrival', () => {
    const guessFirst = startTable();
    const skip = { type: 'forehead.turn.skip', ...guessFirst.scope() } as const;
    guessFirst.miss();
    guessFirst.session.expectReject(skip, FOREHEAD_REASONS.skipTarget);

    const skipFirst = startTable();
    const seat = skipFirst.currentSeat;
    const lateGuess = {
      type: 'forehead.turn.guess',
      ...skipFirst.scope(),
      cardId: skipFirst.match.players[seat]!.answerId,
    } as const;
    skipFirst.skip();
    // Right or wrong, a guess that arrives after the skip is not one.
    skipFirst.session.expectReject(lateGuess, FOREHEAD_REASONS.turn, skipFirst.seatUser(seat));
    expect(skipFirst.match.players[seat]).toMatchObject({ solvedLap: null, wrongIds: [] });
    expect(penaltyOf(skipFirst.state, seat)).toBe(1);

    const removeFirst = startTable();
    removeFirst.passTo(1);
    const guess = {
      type: 'forehead.turn.guess',
      ...removeFirst.scope(),
      cardId: removeFirst.match.players[1]!.answerId,
    } as const;
    removeFirst.remove(1);
    removeFirst.session.expectReject(guess, REASON_NOT_SEATED, 'u1');

    const solvedFirst = startTable();
    solvedFirst.passTo(1);
    solvedFirst.solve();
    solvedFirst.remove(1);
    expect(getForeheadSeatStatus(solvedFirst.match.players[1]!)).toBe('solved');
  });

  it('skips the confirmed seat only, for the host only', () => {
    const table = startTable();
    const skip = { type: 'forehead.turn.skip', ...table.scope() } as const;
    table.session.expectReject(skip, REASON_NOT_HOST, 'u1');
    table.session.expectReject({ ...skip, seat: (skip.seat + 1) % 4 }, FOREHEAD_REASONS.skipTarget);
    table.skip();
    table.session.expectReject(skip, FOREHEAD_REASONS.skipTarget);
    table.restart();
    table.session.expectReject(skip, FOREHEAD_REASONS.phase);
  });

  it('rejects commands of an earlier game after a restart and a new deal', () => {
    const table = startTable();
    const seat = table.currentSeat;
    const [userId] = table.actorOf(seat);
    const old = table.scope();
    const oldRestart = {
      type: 'forehead.game.restart',
      gameSequence: 1,
      expectedPhase: 'playing',
    } as const;
    table.restart();
    table.session.expectReject(oldRestart, FOREHEAD_REASONS.phase);
    table.begin();
    expect(table.state.gameSequence).toBe(2);
    table.session.expectReject(
      { type: 'forehead.turn.pass', ...old },
      FOREHEAD_REASONS.turn,
      userId,
    );
    table.session.expectReject(oldRestart, FOREHEAD_REASONS.phase);
    table.session.expectReject(
      {
        type: 'forehead.player.surrender',
        gameSequence: 1,
        expectedPhase: 'playing',
        seat,
      },
      FOREHEAD_REASONS.phase,
      userId,
    );
  });
});

describe('Forehead surrender and removal', () => {
  it('surrenders on anyone’s turn and only moves the turn for the acting seat', () => {
    const table = startTable();
    const waiting = (table.currentSeat + 2) % 4;
    const before = table.match;
    table.surrender(waiting);
    expect(table.match).toMatchObject({
      cursor: before.cursor,
      turnSequence: before.turnSequence,
      lap: before.lap,
    });
    const acting = table.currentSeat;
    table.surrender(acting);
    expect(table.currentSeat).toBe((acting + 1) % 4);
    table.session.expectReject(
      {
        type: 'forehead.player.surrender',
        gameSequence: 1,
        expectedPhase: 'playing',
        seat: acting,
      },
      FOREHEAD_REASONS.finished,
      table.actorOf(acting)[0],
    );
    table.pass();
    expect(table.currentSeat).toBe((acting + 3) % 4);
  });

  it('cannot surrender for someone else', () => {
    const table = startTable();
    table.session.expectReject(
      { type: 'forehead.player.surrender', gameSequence: 1, expectedPhase: 'playing', seat: 2 },
      FOREHEAD_REASONS.phase,
      'u1',
    );
  });

  it('removes a waiting seat without touching the turn, and the acting seat with a new turn', () => {
    const table = startTable();
    table.passTo(1);
    const before = table.match;
    table.remove(3);
    expect(table.state.roster[3]).toBeUndefined();
    expect(table.match).toMatchObject({
      cursor: before.cursor,
      turnSequence: before.turnSequence,
    });
    expect(getForeheadSeatStatus(table.match.players[3]!)).toBe('exited');
    table.remove(1);
    expect(table.currentSeat).toBe(2);
    expect(table.match.turnSequence).toBe(before.turnSequence + 1);
    expect(penaltyOf(table.state, 1)).toBe(1);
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

  it('checks host, phase, occupant and target of a removal', () => {
    const table = startTable({ humans: 3 });
    const remove = {
      type: 'forehead.player.remove',
      gameSequence: 1,
      expectedPhase: 'playing',
      seat: 1,
      expectedUserId: 'u1',
    } as const;
    table.session.expectReject(remove, REASON_NOT_HOST, 'u2');
    table.session.expectReject({ ...remove, gameSequence: 2 }, FOREHEAD_REASONS.phase);
    table.session.expectReject({ ...remove, expectedPhase: 'ended' }, FOREHEAD_REASONS.phase);
    table.session.expectReject({ ...remove, expectedUserId: 'u2' }, FOREHEAD_REASONS.removeTarget);
    table.session.expectReject({ ...remove, expectedUserId: null }, FOREHEAD_REASONS.removeTarget);
    table.session.expectReject(
      { ...remove, seat: 0, expectedUserId: 'host' },
      FOREHEAD_REASONS.removeSelf,
    );
    table.remove(3, null);
    table.remove(1);
    table.session.expectReject(remove, REASON_SEAT_EMPTY);
  });

  it('keeps an earlier surrender on record when the seat is then removed', () => {
    const table = startTable();
    table.surrender(1);
    table.remove(1);
    expect(table.match.players[1]).toMatchObject({ hasSurrendered: true, isRemoved: true });
    expect(getForeheadSeatStatus(table.match.players[1]!)).toBe('exited');
  });

  it('returns to the lobby without a result when everyone left unsolved', () => {
    const table = startTable();
    table.miss();
    table.surrender(0);
    table.remove(1);
    table.surrender(2);
    table.surrender(3);
    expect(table.state.phase).toEqual({ kind: 'lobby', endedWithoutSolver: true });
    expect(table.session.effects).toEqual([]);
    expect(table.state.xpSettled).toBe(false);
    table.send({ type: 'room.seat.take', seat: 1, profile: { displayName: 'P1' } }, 'u1');
    table.begin();
    table.restart();
    expect(table.state.phase).toEqual({ kind: 'lobby', endedWithoutSolver: false });
  });
});

describe('Forehead result', () => {
  /** Plays the design's scoring table: 3+0, 2+1, 4+2 solved, 1+0 surrendered. */
  function playScoringTable() {
    const table = startTable({ config: { themes: ['animals', 'objects', 'jobs'] } });
    // What each seat does in its turns, one after the other: every turn is one question.
    const plan = [
      ['pass', 'pass', 'solve'],
      ['miss', 'solve'],
      ['pass', 'miss', 'miss', 'solve'],
      ['surrender'],
    ] as const;
    while (table.state.phase.kind === 'playing') {
      const seat = table.currentSeat;
      const move = plan[seat]![table.match.players[seat]!.askCount - 1]!;
      if (move === 'surrender') table.surrender(seat);
      else table[move]();
    }
    return table;
  }

  it('ranks the scoring table 1, 1, 3 and leaves the surrendered seat unranked', () => {
    const table = playScoringTable();
    const { rows, themes } = endedResult(table.state);
    expect(themes).toEqual(['animals', 'objects', 'jobs']);
    expect(rows.map((row) => [row.askCount, row.wrongCount, row.rank])).toEqual([
      [3, 0, 1],
      [2, 1, 1],
      [4, 2, 3],
      [1, 0, null],
    ]);
    expect(rows.map(getForeheadSeatStatus)).toEqual(['solved', 'solved', 'solved', 'surrendered']);
    expect(getForeheadLifecycle(table.state)).toBe('ended');
  });

  it('ranks everyone first when all solve in the first lap, and one solver alone first', () => {
    const even = startTable();
    for (let seat = 0; seat < 4; seat += 1) even.solve();
    expect(endedResult(even.state).rows.map((row) => [row.askCount, row.rank])).toEqual(
      Array.from({ length: 4 }, () => [1, 1]),
    );

    const alone = startTable();
    alone.passTo(0);
    alone.solve();
    for (const seat of [1, 2, 3]) alone.surrender(seat);
    expect(endedResult(alone.state).rows.map((row) => row.rank)).toEqual([1, null, null, null]);
  });

  it('freezes the result: a later removal only clears the seat', () => {
    const table = playScoringTable();
    const before = endedResult(table.state);
    table.remove(1);
    expect(table.state.roster[1]).toBeUndefined();
    expect(endedResult(table.state)).toEqual(before);
    expect(table.session.effects).toHaveLength(1);
    for (const command of [
      { type: 'forehead.turn.guess', gameSequence: 1, turnSequence: 1, seat: 0, cardId: 'A01' },
      { type: 'forehead.turn.pass', gameSequence: 1, turnSequence: 1, seat: 0 },
    ] as const) {
      table.session.expectReject(command, FOREHEAD_REASONS.turn);
    }
    table.restart();
    expect(table.state.phase).toEqual({ kind: 'lobby', endedWithoutSolver: false });
    expect(Object.keys(table.state.roster)).toEqual(['0', '2', '3']);
    expect(table.session.effects).toHaveLength(1);
  });

  it('ends by a removal when the last guessing seat is taken out', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.passTo(0);
    table.solve();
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
    table.solve(); // seat 0: solved in its first turn
    table.miss(); // seat 1: one rejected guess, then surrenders in its second turn
    table.pass(); // seat 2: had turns but never guessed, then removed
    table.pass(); // seat 3: solves last, in its second turn
    table.surrender(1);
    table.remove(2);
    table.solve();
    const effects = table.session.effects;
    expect(effects).toHaveLength(1);
    expect(effects[0]!.payload).toEqual({
      roundId: 'forehead:game:1',
      completedAt: 9_000,
      completionVersion: 2,
      participantUserIds: ['host', 'u1', 'u3'],
      stats: [
        { userId: 'host', gamesPlayed: 1, solved: 1, wins: 1, asks: 1, mistakes: 0 },
        { userId: 'u1', gamesPlayed: 1, solved: 0, wins: 0, asks: 2, mistakes: 1 },
        { userId: 'u3', gamesPlayed: 1, solved: 1, wins: 0, asks: 2, mistakes: 0 },
      ],
      history: {
        practice: false,
        players: [
          {
            userId: 'host',
            seat: 0,
            role: expect.stringMatching(/^A\d\d$/) as unknown,
            team: null,
            outcome: 'win',
            score: null,
            details: { solved: 1, wins: 1, asks: 1, mistakes: 0, penalty: 1, rank: 1 },
          },
          expect.objectContaining({
            userId: 'u1',
            outcome: null,
            details: { solved: 0, wins: 0, asks: 2, mistakes: 1, penalty: 3, surrendered: 1 },
          }),
          expect.objectContaining({
            userId: 'u2',
            outcome: null,
            details: { solved: 0, wins: 0, asks: 2, mistakes: 0, penalty: 2, exited: 1 },
          }),
          expect.objectContaining({
            userId: 'u3',
            outcome: 'loss',
            details: { solved: 1, wins: 0, asks: 2, mistakes: 0, penalty: 2, rank: 2 },
          }),
        ],
      },
    });
  });

  it('counts a seat the host removed after its guess, wrong or right', () => {
    const table = startTableAt(1);
    table.miss();
    table.remove(1);
    table.solve(); // seat 2
    table.remove(2);
    table.solve(); // seat 3
    table.solve(); // seat 0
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
    table.solve();
    table.solve();
    table.restart();
    table.begin();
    table.solve();
    table.solve();
    expect(table.session.effects.map((effect) => effect.payload.roundId)).toEqual([
      'forehead:game:1',
      'forehead:game:2',
    ]);
  });

  it('settles nothing for a game that started with a test seat, even after its removal', () => {
    const table = startTable({ humans: 3 });
    table.remove(3, null);
    for (let seat = 0; seat < 3; seat += 1) table.solve();
    expect(endedResult(table.state).rows.map((row) => row.rank)).toEqual([1, 1, 1, null]);
    expect(table.session.effects).toEqual([]);
  });

  it('settles normally when a test seat only sat in the lobby', () => {
    const table = createTable({ config: { numberOfPlayers: 2 }, humans: 1 });
    table.fillBots();
    table.send({ type: 'room.seat.kick', seat: 1 });
    table.send({ type: 'room.seat.take', seat: 1, profile: { displayName: 'P1' } }, 'u1');
    table.begin();
    table.solve();
    table.solve();
    expect(table.session.effects).toHaveLength(1);
  });

  it('settles nothing when the host restarts a running game', () => {
    const table = startTable();
    table.solve();
    table.restart();
    expect(table.session.effects).toEqual([]);
    expect(foreheadEngine.getLifecycle(table.state)).toBe('setup');
  });
});
