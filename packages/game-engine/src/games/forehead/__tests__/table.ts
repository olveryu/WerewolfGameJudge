/** A Forehead table played through authoritative commands, never through injected progress. */

import { expect, vi } from 'vitest';

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import { createSeededRng } from '../../../platform/random';
import type { ForeheadCommand } from '../commands/types';
import { projectForeheadStateForUser } from '../domain/visibility';
import { foreheadEngine } from '../engine';
import { FOREHEAD_VIEW_CODEC } from '../state/codec';
import { parseForeheadState } from '../state/parseState';
import {
  DEFAULT_FOREHEAD_CONFIG,
  type ForeheadConfig,
  type ForeheadMatch,
  type ForeheadResult,
  type ForeheadState,
} from '../state/types';
import type { ForeheadView } from '../state/view';

export function playingMatch(state: ForeheadState): ForeheadMatch {
  if (state.phase.kind !== 'playing') throw new Error(`Not playing: ${state.phase.kind}`);
  return state.phase.match;
}

export function endedResult(state: ForeheadState): ForeheadResult {
  if (state.phase.kind !== 'ended') throw new Error(`Not ended: ${state.phase.kind}`);
  return state.phase.result;
}

/** The view exactly as a client decodes it from the wire. */
export function viewFor(state: ForeheadState, userId: string): ForeheadView {
  const wire = JSON.stringify(projectForeheadStateForUser(state, userId));
  const decoded = FOREHEAD_VIEW_CODEC.parse(JSON.parse(wire));
  expect(JSON.stringify(decoded)).toBe(wire);
  return decoded;
}

/** Runs a deal, which draws from the platform's secure source, on a repeatable sequence. */
function withSequence<T>(seed: string, deal: () => T): T {
  const rng = createSeededRng(seed);
  const source = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
    if (!(array instanceof Uint32Array)) throw new Error('Unexpected secure random request');
    array[0] = Math.floor(rng() * 0x100000000);
    return array;
  });
  try {
    return deal();
  } finally {
    source.mockRestore();
  }
}

interface TableOptions {
  readonly config?: Partial<ForeheadConfig>;
  /** Humans in the first seats; the host is seat 0 unless `isHostSeated` is false. */
  readonly humans?: number;
  readonly isHostSeated?: boolean;
  /** Names the repeatable card sequence of every deal of this table. */
  readonly cards?: string;
}

/** Seats the humans, fills the rest with test seats and starts, unless told to stop earlier. */
export function createTable(options: TableOptions = {}) {
  const config = { ...DEFAULT_FOREHEAD_CONFIG, ...options.config };
  const humans = options.humans ?? config.numberOfPlayers;
  const session = createEngineSession(foreheadEngine, {
    config,
    parse: parseForeheadState,
  });
  const seatUser = (seat: number) =>
    seat === 0 && options.isHostSeated !== false ? 'host' : `u${seat}`;
  const checkState = () => {
    // Persistence compares the serialized state with its parse round-trip byte for byte.
    const json = JSON.stringify(session.state);
    expect(JSON.stringify(parseForeheadState(JSON.parse(json)))).toBe(json);
    for (const userId of [
      'host',
      'outsider',
      ...Array.from({ length: humans }, (_, i) => seatUser(i)),
    ])
      viewFor(session.state, userId);
  };
  const send = (
    command: ForeheadCommand,
    userId = 'host',
    controlledSeat: number | null = null,
  ) => {
    session.send(command, userId, controlledSeat);
    checkState();
    return session.state;
  };
  for (let seat = 0; seat < humans; seat += 1) {
    session.send(
      { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
      seatUser(seat),
    );
  }

  const table = {
    session,
    seatUser,
    send,
    get state() {
      return session.state;
    },
    get match() {
      return playingMatch(session.state);
    },
    get currentSeat() {
      const { order, cursor } = playingMatch(session.state);
      return order[cursor]!;
    },
    fillBots: () => send({ type: 'room.seat.fillBots' }),
    begin: () =>
      withSequence(`${options.cards ?? 'cards'}:${session.state.gameSequence}`, () =>
        send({
          type: 'forehead.game.begin',
          gameSequence: session.state.gameSequence,
          expectedPhase: 'lobby',
          themes: session.state.config.themes,
        }),
      ),
    /** The account and controlled seat a seat acts through. */
    actorOf: (seat: number): readonly [string, number | null] =>
      playingMatch(session.state).players[seat]?.userId == null
        ? ['host', seat]
        : [seatUser(seat), null],
    scope: () => ({
      gameSequence: session.state.gameSequence,
      turnSequence: playingMatch(session.state).turnSequence,
      seat: table.currentSeat,
    }),
    pass: () =>
      send({ type: 'forehead.turn.pass', ...table.scope() }, ...table.actorOf(table.currentSeat)),
    guess: (cardId: string) =>
      send(
        { type: 'forehead.turn.guess', ...table.scope(), cardId },
        ...table.actorOf(table.currentSeat),
      ),
    solve: () => table.guess(playingMatch(session.state).players[table.currentSeat]!.answerId),
    /** Guess the first card of the acting seat that is neither its own nor already wrong. */
    miss: () => {
      const player = playingMatch(session.state).players[table.currentSeat]!;
      const cardId = player.candidateIds.find(
        (id) => id !== player.answerId && !player.wrongIds.includes(id),
      )!;
      table.guess(cardId);
      return cardId;
    },
    skip: () => send({ type: 'forehead.turn.skip', ...table.scope() }),
    surrender: (seat: number) =>
      send(
        {
          type: 'forehead.player.surrender',
          gameSequence: session.state.gameSequence,
          expectedPhase: 'playing',
          seat,
        },
        ...table.actorOf(seat),
      ),
    remove: (seat: number, expectedUserId: string | null = seatUser(seat)) => {
      const { kind } = session.state.phase;
      if (kind === 'lobby') throw new Error('Use room.seat.kick in the lobby');
      return send({
        type: 'forehead.player.remove',
        gameSequence: session.state.gameSequence,
        expectedPhase: kind,
        seat,
        expectedUserId,
      });
    },
    restart: () => {
      const { kind } = session.state.phase;
      if (kind === 'lobby') throw new Error('Nothing to restart');
      return send({
        type: 'forehead.game.restart',
        gameSequence: session.state.gameSequence,
        expectedPhase: kind,
      });
    },
    /** Pass until this seat acts. */
    passTo: (seat: number) => {
      for (let step = 0; step < 16 && table.currentSeat !== seat; step += 1) table.pass();
      expect(table.currentSeat).toBe(seat);
    },
  };
  return table;
}

/** A started game whose drawn first seat is `seat`. */
export function startTableAt(seat: number, options: TableOptions = {}) {
  for (let index = 0; index < 200; index += 1) {
    const table = startTable({ ...options, cards: `first:${index}` });
    if (table.currentSeat === seat) return table;
  }
  throw new Error(`No sequence starts at seat ${seat}`);
}

/** A started game: every human seated, the remaining seats filled with test seats. */
export function startTable(options: TableOptions = {}) {
  const table = createTable(options);
  const seats = options.config?.numberOfPlayers ?? DEFAULT_FOREHEAD_CONFIG.numberOfPlayers;
  if ((options.humans ?? seats) < seats) table.fillBots();
  table.begin();
  return table;
}
