/**
 * 猜猜我是谁 games played through the real engine for client tests and the offline preview. Turns
 * are always played by whichever seat acts; a fixture that reads 💩 names its first seat, because
 * every turn costs one.
 */

import {
  DEFAULT_FOREHEAD_CONFIG,
  type ForeheadCommand,
  foreheadEngine,
  type ForeheadState,
  type ForeheadTheme,
  type ForeheadView,
  isBotSeat,
  projectForeheadStateForUser,
} from '@game-judge/game-engine/games/forehead/public';

import type { ReviewTestRounds } from './reviewTestRounds';

/** Applies one command as `userId` (the host by default); a rejected command fails the test. */
export function driveForeheadTestCommand(
  state: ForeheadState,
  command: ForeheadCommand,
  userId = 'host',
  controlledSeat: number | null = null,
): ForeheadState {
  const decision = foreheadEngine.decide(state, command, {
    actor: { kind: 'user', userId },
    controlledSeat,
    nowMs: 1000,
    commandId: command.type,
    randomSeed: 'seed',
  });
  if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
  return decision.events.reduce(foreheadEngine.evolve, state);
}

/** The account of a human seat: the host in seat 0, then `u1`, `u2`… */
function foreheadTestUser(seat: number): string {
  return seat === 0 ? 'host' : `u${seat}`;
}

const HUMAN_NAMES = ['房主', '小明', '小林', '小雨', '小周', '小吴', '小郑', '小王'] as const;

/** A full lobby: four seats with the host, `u1` and two bots unless told otherwise. */
export function buildForeheadTestLobby({
  players = 4,
  humans = 2,
  themes = ['animals'],
}: {
  readonly players?: number;
  readonly humans?: number;
  readonly themes?: readonly ForeheadTheme[];
} = {}): ForeheadState {
  let state = foreheadEngine.createInitialState(
    { ...DEFAULT_FOREHEAD_CONFIG, numberOfPlayers: players, themes },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  for (const [seat, displayName] of HUMAN_NAMES.slice(0, humans).entries()) {
    state = driveForeheadTestCommand(
      state,
      { type: 'room.seat.take', seat, profile: { displayName } },
      foreheadTestUser(seat),
    );
  }
  return humans === players
    ? state
    : driveForeheadTestCommand(state, { type: 'room.seat.fillBots' });
}

/**
 * Starts a game from a full lobby, resetting a finished game first.
 * @param firstSeat Deals again until this seat is drawn to act first; any seat when omitted.
 */
export function startForeheadTestGame(from: ForeheadState, firstSeat?: number): ForeheadState {
  const lobby =
    from.phase.kind === 'ended'
      ? driveForeheadTestCommand(from, {
          type: 'forehead.game.restart',
          gameSequence: from.gameSequence,
          expectedPhase: 'ended',
        })
      : from;
  for (let deal = 0; deal < 1000; deal += 1) {
    const started = driveForeheadTestCommand(lobby, {
      type: 'forehead.game.begin',
      gameSequence: lobby.gameSequence,
      expectedPhase: 'lobby',
      themes: lobby.config.themes,
    });
    if (firstSeat === undefined || getForeheadTestTurn(started) === firstSeat) return started;
  }
  throw new Error(`No Forehead deal starts at seat ${firstSeat}`);
}

function matchOf(state: ForeheadState) {
  if (state.phase.kind !== 'playing') throw new Error(`No Forehead game runs: ${state.phase.kind}`);
  return state.phase.match;
}

function playerOf(state: ForeheadState, seat: number) {
  const player = matchOf(state).players.find((entry) => entry.seat === seat);
  if (player === undefined) throw new Error(`Forehead seat ${seat} has no player`);
  return player;
}

function getForeheadTestTurn(state: ForeheadState): number {
  const { order, cursor } = matchOf(state);
  const seat = order[cursor];
  if (seat === undefined) throw new Error(`Forehead cursor ${cursor} is out of the ring`);
  return seat;
}

/** The card on a seat's own forehead, which only a test reads from the authoritative state. */
export function getForeheadTestAnswer(state: ForeheadState, seat: number): string {
  return playerOf(state, seat).answerId;
}

/** A card of a seat that is neither its own nor already wrong. */
export function getForeheadTestMiss(state: ForeheadState, seat: number): string {
  const { answerId, candidateIds, wrongIds } = playerOf(state, seat);
  const cardId = candidateIds.find((id) => id !== answerId && !wrongIds.includes(id));
  if (cardId === undefined) throw new Error(`Forehead seat ${seat} has no wrong card left`);
  return cardId;
}

function driveAsSeat(state: ForeheadState, seat: number, command: ForeheadCommand): ForeheadState {
  return isBotSeat(state.roster, seat)
    ? driveForeheadTestCommand(state, command, 'host', seat)
    : driveForeheadTestCommand(state, command, foreheadTestUser(seat));
}

export type ForeheadTestMove = 'pass' | 'solve' | 'miss';

/** One move by the seat whose turn it is. */
export function playForeheadTestMove(state: ForeheadState, move: ForeheadTestMove): ForeheadState {
  const seat = getForeheadTestTurn(state);
  const turn = {
    gameSequence: state.gameSequence,
    turnSequence: matchOf(state).turnSequence,
    seat,
  };
  switch (move) {
    case 'pass':
      return driveAsSeat(state, seat, { type: 'forehead.turn.pass', ...turn });
    case 'solve':
      return driveAsSeat(state, seat, {
        type: 'forehead.turn.guess',
        ...turn,
        cardId: getForeheadTestAnswer(state, seat),
      });
    case 'miss':
      return driveAsSeat(state, seat, {
        type: 'forehead.turn.guess',
        ...turn,
        cardId: getForeheadTestMiss(state, seat),
      });
  }
}

/** Everyone passes until `seat` acts. */
export function passForeheadTurnTo(state: ForeheadState, seat: number): ForeheadState {
  let next = state;
  for (const _seat of matchOf(state).order) {
    if (getForeheadTestTurn(next) === seat) return next;
    next = playForeheadTestMove(next, 'pass');
  }
  throw new Error(`Forehead seat ${seat} never acts`);
}

export function surrenderForeheadTestSeat(state: ForeheadState, seat: number): ForeheadState {
  return driveAsSeat(state, seat, {
    type: 'forehead.player.surrender',
    gameSequence: state.gameSequence,
    expectedPhase: 'playing',
    seat,
  });
}

/** The host removes a seat, in a running or a finished game. */
export function removeForeheadTestSeat(state: ForeheadState, seat: number): ForeheadState {
  if (state.phase.kind === 'lobby') throw new Error('The lobby removes seats with room.seat.kick');
  return driveForeheadTestCommand(state, {
    type: 'forehead.player.remove',
    gameSequence: state.gameSequence,
    expectedPhase: state.phase.kind,
    seat,
    expectedUserId: isBotSeat(state.roster, seat) ? null : foreheadTestUser(seat),
  });
}

/**
 * Plays a fresh game to its end: seat 0 guesses right in its first turn, seat 1 in its third, the
 * last seat misses once and then solves, and every other seat surrenders. Whoever starts, four
 * seats collect 1, 3 and 3 💩 and rank 1, 2, 2, with one surrender.
 */
export function endForeheadTestGame(playing: ForeheadState): ForeheadState {
  const lastSeat = matchOf(playing).players.length - 1;
  let state = playing;
  while (state.phase.kind === 'playing') {
    const seat = getForeheadTestTurn(state);
    const { askCount, wrongIds } = playerOf(state, seat);
    if (seat === 1 && askCount < 3) state = playForeheadTestMove(state, 'pass');
    else if (seat === lastSeat && seat > 1 && wrongIds.length === 0)
      state = playForeheadTestMove(state, 'miss');
    else if (seat <= 1 || seat === lastSeat) state = playForeheadTestMove(state, 'solve');
    else state = surrenderForeheadTestSeat(state, seat);
  }
  return state;
}

/** Everyone guesses right in their first turn: all of them share first place. */
export function tieForeheadTestGame(playing: ForeheadState): ForeheadState {
  let state = playing;
  while (state.phase.kind === 'playing') state = playForeheadTestMove(state, 'solve');
  return state;
}

/** Everyone surrenders: the game is void and the room is back in its lobby. */
export function voidForeheadTestGame(playing: ForeheadState): ForeheadState {
  let state = playing;
  while (state.phase.kind === 'playing')
    state = surrenderForeheadTestSeat(state, getForeheadTestTurn(state));
  return state;
}

/** What `userId`'s device receives, decoded nowhere else than from the engine's own projection. */
export function viewForeheadAs(state: ForeheadState, userId: string): ForeheadView {
  return projectForeheadStateForUser(state, userId);
}

export const FOREHEAD_REVIEW_ROUNDS: ReviewTestRounds<ForeheadView> = {
  lobby: () => viewForeheadAs(buildForeheadTestLobby(), 'host'),
  ended: () =>
    viewForeheadAs(endForeheadTestGame(startForeheadTestGame(buildForeheadTestLobby())), 'host'),
  nextRound: (ended) => ({ ...ended, gameSequence: ended.gameSequence + 1 }),
};
