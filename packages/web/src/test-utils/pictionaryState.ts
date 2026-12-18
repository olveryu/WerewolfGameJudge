/** Canonical Pictionary states for client tests (AU-46): minimal, and a round played through. */

import type {
  PictionaryCommand,
  PictionaryCommandInput,
  PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import {
  createPictionaryCommand,
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryExpectedKind,
  getPictionaryRelayStepCount,
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_WIDTH,
  pictionaryEngine,
} from '@game-judge/game-engine/games/pictionary/public';

import type { ReviewTestRounds } from './reviewTestRounds';

const ROOM_CODE = 'ABCD';
const HOST_USER_ID = 'host-1';

/** The players of `playPictionaryTestRound`, by seat; the host sits at seat 0. */
export const PICTIONARY_TEST_PLAYER_NAMES = ['阿杰', '小雨', '大熊', '米粒'] as const;

/** One scripted round of `playPictionaryTestRound`. */
export interface PictionaryTestRound {
  /** Per relay step, the seats that hand nothing in; steps past the list miss nobody. */
  readonly missedSeats?: readonly (readonly number[])[];
  /**
   * Returns the state as this step's phase opens (settling: nothing handed in yet; gallery: the
   * last step, before the host finishes it).
   */
  readonly stopAt?: {
    readonly stepIndex: number;
    readonly phase: 'answering' | 'settling' | 'transition' | 'gallery';
  };
}

type CommandContext = Parameters<typeof pictionaryEngine.decide>[2];

/** The engine's initial lobby state for room ABCD, with field overrides. */
export function buildPictionaryTestState(
  overrides: Partial<PictionaryState> = {},
): PictionaryState {
  return {
    ...pictionaryEngine.createInitialState(DEFAULT_PICTIONARY_CONFIG, {
      roomCode: ROOM_CODE,
      hostUserId: HOST_USER_ID,
      nowMs: 0,
      commandId: 'create',
    }),
    ...overrides,
  };
}

/** The text a seat writes at a text step of `playPictionaryTestRound` (the prompt or a guess). */
export function pictionaryTestText(stepIndex: number, seat: number): string {
  return `第${stepIndex + 1}棒·${PICTIONARY_TEST_PLAYER_NAMES[seat]}的文字`;
}

/**
 * Plays a four-seat round through the real engine: every seat marks each
 * untimed step done, the armed 5 s countdown settles at its deadline
 * through the system channel, then each seat hands in its
 * text (`pictionaryTestText`), its uploaded drawing, or nothing as the
 * script says. The round ends with the host finishing the gallery or
 * stops where `stopAt` says.
 */
export function playPictionaryTestRound(round: PictionaryTestRound = {}): PictionaryState {
  const numberOfPlayers = PICTIONARY_TEST_PLAYER_NAMES.length;
  let nowMs = 0;
  let commandNumber = 0;
  let state = pictionaryEngine.createInitialState(
    { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers },
    { roomCode: ROOM_CODE, hostUserId: HOST_USER_ID, nowMs, commandId: 'create' },
  );
  const read = (): PictionaryState => state;
  const execution = () => {
    commandNumber += 1;
    return { nowMs, commandId: `command:${commandNumber}`, randomSeed: `seed:${commandNumber}` };
  };
  const apply = (command: PictionaryCommand, context: CommandContext) => {
    const decision = pictionaryEngine.decide(state, command, context);
    if (decision.kind === 'reject') {
      throw new Error(`[FAIL-FAST] ${command.type} rejected: ${decision.reason}`);
    }
    state = pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state));
  };
  // Seat commands bind the seat's task; host and room commands bind none.
  const asSeat = (input: PictionaryCommandInput, seat: number, taskSeat: number | null) =>
    apply(createPictionaryCommand(read(), input, taskSeat), {
      actor: { kind: 'user', userId: seat === 0 ? HOST_USER_ID : `u${seat}` },
      controlledSeat: null,
      ...execution(),
    });
  const asSystem = (command: PictionaryCommand) =>
    apply(command, {
      actor: { kind: 'system', effectId: 'effect:test' },
      controlledSeat: null,
      ...execution(),
    });
  const settle = () => {
    const { deadlineAt, phase } = read();
    if (deadlineAt === null) throw new Error(`[FAIL-FAST] Pictionary ${phase} has no deadline`);
    nowMs = deadlineAt;
    asSystem({ type: 'pictionary.phase.settleExpired' });
  };
  const handIn = (stepIndex: number, seat: number) => {
    if (round.missedSeats?.[stepIndex]?.includes(seat) === true) {
      asSeat({ type: 'pictionary.task.empty.submit' }, seat, seat);
      return;
    }
    if (getPictionaryExpectedKind(stepIndex) === 'text') {
      asSeat(
        { type: 'pictionary.text.submit', text: pictionaryTestText(stepIndex, seat) },
        seat,
        seat,
      );
      return;
    }
    asSeat({ type: 'pictionary.drawing.reserve' }, seat, seat);
    const reservation = read().reservations.find((candidate) => candidate.authorSeat === seat);
    if (reservation === undefined) {
      throw new Error(`[FAIL-FAST] Pictionary seat ${seat} reserved no drawing`);
    }
    asSystem({
      type: 'pictionary.drawing.commit',
      submissionId: reservation.submissionId,
      media: {
        objectKey: `pictionary/test/${reservation.submissionId}.png`,
        contentType: 'image/png',
        width: PICTIONARY_DRAWING_WIDTH,
        height: PICTIONARY_DRAWING_HEIGHT,
        byteLength: 2048,
        sha256: `sha-${reservation.submissionId}`,
        replay: null,
      },
    });
  };

  PICTIONARY_TEST_PLAYER_NAMES.forEach((displayName, seat) =>
    asSeat({ type: 'room.seat.take', seat, profile: { displayName } }, seat, null),
  );
  asSeat({ type: 'pictionary.game.begin' }, 0, null);
  const stepCount = getPictionaryRelayStepCount(numberOfPlayers);
  const isStopAt = (stepIndex: number, phase: PictionaryState['phase']) => {
    if (round.stopAt?.stepIndex !== stepIndex || round.stopAt.phase !== phase) return false;
    if (read().phase !== phase) {
      throw new Error(
        `[FAIL-FAST] Pictionary step ${stepIndex} is in ${read().phase}, not ${phase}`,
      );
    }
    return true;
  };
  for (let stepIndex = 0; stepIndex < stepCount; stepIndex += 1) {
    if (isStopAt(stepIndex, 'answering')) return read();
    for (let seat = 0; seat < numberOfPlayers; seat += 1) {
      asSeat({ type: 'pictionary.task.ready.set', isReady: true }, seat, seat);
    }
    settle();
    if (isStopAt(stepIndex, 'settling')) return read();
    for (let seat = 0; seat < numberOfPlayers; seat += 1) handIn(stepIndex, seat);
    if (isStopAt(stepIndex, 'transition')) return read();
    settle();
  }
  if (isStopAt(stepCount - 1, 'gallery')) return read();
  asSeat({ type: 'pictionary.gallery.finish' }, 0, null);
  const ended = read();
  if (ended.phase !== 'ended') {
    throw new Error(`[FAIL-FAST] Pictionary test round stopped in ${ended.phase}`);
  }
  return ended;
}

/**
 * Applies one command to a `playPictionaryTestRound` state at `nowMs`: as the seat's player
 * (seat 0 is the host) bound to that seat's task, or, with `seat: null`, as the host bound to no
 * task. Rejections fail fast.
 */
export function drivePictionaryTestCommand(
  state: PictionaryState,
  input: PictionaryCommandInput,
  seat: number | null,
  nowMs: number,
): PictionaryState {
  const userId = seat === null || seat === 0 ? HOST_USER_ID : `u${seat}`;
  const command = createPictionaryCommand(state, input, seat);
  const decision = pictionaryEngine.decide(state, command, {
    actor: { kind: 'user', userId },
    controlledSeat: null,
    nowMs,
    commandId: `drive:${input.type}:${nowMs}`,
    randomSeed: `drive:${input.type}:${nowMs}`,
  });
  if (decision.kind === 'reject') {
    throw new Error(`[FAIL-FAST] ${input.type} rejected: ${decision.reason}`);
  }
  return pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state));
}

/**
 * Delivers the system settle at the state's armed deadline (the 5 s ready countdown, or a
 * transition), as the Worker does. Fails fast when nothing is armed.
 */
export function settlePictionaryTestDeadline(state: PictionaryState): PictionaryState {
  const { deadlineAt, phase } = state;
  if (deadlineAt === null) throw new Error(`[FAIL-FAST] Pictionary ${phase} has no deadline`);
  const decision = pictionaryEngine.decide(
    state,
    { type: 'pictionary.phase.settleExpired' },
    {
      actor: { kind: 'system', effectId: 'effect:test' },
      controlledSeat: null,
      nowMs: deadlineAt,
      commandId: `settle:${deadlineAt}`,
      randomSeed: `settle:${deadlineAt}`,
    },
  );
  if (decision.kind === 'reject') {
    throw new Error(`[FAIL-FAST] pictionary.phase.settleExpired rejected: ${decision.reason}`);
  }
  return pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state));
}

export const PICTIONARY_REVIEW_ROUNDS: ReviewTestRounds<PictionaryState> = {
  lobby: () => buildPictionaryTestState(),
  ended: () => playPictionaryTestRound(),
  nextRound: (ended) => ({ ...ended, roundNumber: ended.roundNumber + 1 }),
};
