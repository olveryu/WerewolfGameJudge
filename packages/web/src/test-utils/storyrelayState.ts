/** Canonical StoryRelay states for client tests (AU-46): minimal, and a round played through. */

import type {
  StoryRelayCommand,
  StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import {
  DEFAULT_STORY_RELAY_CONFIG,
  getStoryRelayTaskForSeat,
  storyRelayEngine,
} from '@game-judge/game-engine/games/storyrelay/public';

import type { ReviewTestRounds } from './reviewTestRounds';

const ROOM_CODE = 'ABCD';
const HOST_USER_ID = 'host-1';

/** The players of `playStoryRelayTestRound`, by seat; the host sits at seat 0. */
export const STORY_RELAY_TEST_PLAYER_NAMES = ['阿杰', '小雨', '大熊', '米粒'] as const;

/** One scripted round of `playStoryRelayTestRound`. */
export interface StoryRelayTestRound {
  /** Per relay step, the seats that hand in a blank; steps past the list blank nobody. */
  readonly blankSeats?: readonly (readonly number[])[];
  /**
   * Returns the state as this step's phase opens (answering: nobody ready yet; settling: everyone
   * was ready and the countdown expired, nothing handed in; gallery: the last step, before the host finishes the playback).
   */
  readonly stopAt?: {
    readonly stepIndex: number;
    readonly phase: 'answering' | 'settling' | 'transition' | 'gallery';
  };
}

type CommandContext = Parameters<typeof storyRelayEngine.decide>[2];

/** The engine's initial lobby state for room ABCD, with field overrides. */
export function buildStoryRelayTestState(
  overrides: Partial<StoryRelayState> = {},
): StoryRelayState {
  return {
    ...storyRelayEngine.createInitialState(DEFAULT_STORY_RELAY_CONFIG, {
      roomCode: ROOM_CODE,
      hostUserId: HOST_USER_ID,
      nowMs: 0,
      commandId: 'create',
    }),
    ...overrides,
  };
}

/** The passage a seat writes at a relay step of `playStoryRelayTestRound`. */
export function storyRelayTestText(stepIndex: number, seat: number): string {
  return `第${stepIndex + 1}棒·${STORY_RELAY_TEST_PLAYER_NAMES[seat]}写下的段落`;
}

/**
 * Plays a four-seat round through the real engine: every seat marks each
 * untimed step ready, the armed 5 s countdown settles at its deadline,
 * then each seat hands in its passage (`storyRelayTestText`) or a blank
 * as the script says, and the transition settles at its deadline through
 * the system channel. The round ends with the host finishing the
 * playback or stops at `stopAt`.
 */
export function playStoryRelayTestRound(round: StoryRelayTestRound = {}): StoryRelayState {
  const numberOfPlayers = STORY_RELAY_TEST_PLAYER_NAMES.length;
  let nowMs = 0;
  let commandNumber = 0;
  let state = storyRelayEngine.createInitialState(
    { ...DEFAULT_STORY_RELAY_CONFIG, numberOfPlayers },
    { roomCode: ROOM_CODE, hostUserId: HOST_USER_ID, nowMs, commandId: 'create' },
  );
  const read = (): StoryRelayState => state;
  const execution = () => {
    commandNumber += 1;
    return { nowMs, commandId: `command:${commandNumber}`, randomSeed: `seed:${commandNumber}` };
  };
  const apply = (command: StoryRelayCommand, context: CommandContext) => {
    const decision = storyRelayEngine.decide(state, command, context);
    if (decision.kind === 'reject') {
      throw new Error(`[FAIL-FAST] ${command.type} rejected: ${decision.reason}`);
    }
    state = storyRelayEngine.normalize(decision.events.reduce(storyRelayEngine.evolve, state));
  };
  const asSeat = (command: StoryRelayCommand, seat: number) =>
    apply(command, {
      actor: { kind: 'user', userId: seat === 0 ? HOST_USER_ID : `u${seat}` },
      controlledSeat: null,
      ...execution(),
    });
  const taskOf = (seat: number) => {
    const task = getStoryRelayTaskForSeat(read(), seat);
    if (task === null) throw new Error(`[FAIL-FAST] Story Relay seat ${seat} has no task`);
    return { roundId: task.roundId, stepIndex: task.stepIndex, chainId: task.chainId };
  };
  const settle = () => {
    const { deadlineAt, phase } = read();
    if (deadlineAt === null) throw new Error(`[FAIL-FAST] Story Relay ${phase} has no deadline`);
    nowMs = deadlineAt;
    apply(
      { type: 'storyrelay.phase.settleExpired' },
      { actor: { kind: 'system', effectId: 'effect:test' }, controlledSeat: null, ...execution() },
    );
  };

  STORY_RELAY_TEST_PLAYER_NAMES.forEach((displayName, seat) =>
    asSeat({ type: 'room.seat.take', seat, profile: { displayName } }, seat),
  );
  asSeat({ type: 'storyrelay.game.begin' }, 0);
  const isStopAt = (stepIndex: number, phase: StoryRelayState['phase']) => {
    if (round.stopAt?.stepIndex !== stepIndex || round.stopAt.phase !== phase) return false;
    if (read().phase !== phase) {
      throw new Error(
        `[FAIL-FAST] Story Relay step ${stepIndex} is in ${read().phase}, not ${phase}`,
      );
    }
    return true;
  };
  for (let stepIndex = 0; stepIndex < numberOfPlayers; stepIndex += 1) {
    if (isStopAt(stepIndex, 'answering')) return read();
    for (let seat = 0; seat < numberOfPlayers; seat += 1) {
      asSeat({ type: 'storyrelay.task.ready.set', ...taskOf(seat), isReady: true }, seat);
    }
    settle();
    if (isStopAt(stepIndex, 'settling')) return read();
    for (let seat = 0; seat < numberOfPlayers; seat += 1) {
      asSeat(
        round.blankSeats?.[stepIndex]?.includes(seat) === true
          ? { type: 'storyrelay.task.empty.submit', ...taskOf(seat) }
          : {
              type: 'storyrelay.text.submit',
              ...taskOf(seat),
              text: storyRelayTestText(stepIndex, seat),
            },
        seat,
      );
    }
    if (isStopAt(stepIndex, 'transition')) return read();
    settle();
  }
  if (isStopAt(numberOfPlayers - 1, 'gallery')) return read();
  asSeat({ type: 'storyrelay.gallery.finish', phaseRevision: read().phaseRevision }, 0);
  const ended = read();
  if (ended.phase !== 'ended') {
    throw new Error(`[FAIL-FAST] Story Relay test round stopped in ${ended.phase}`);
  }
  return ended;
}

/**
 * Applies one seat command to a `playStoryRelayTestRound` state at `nowMs`, as that seat's player
 * (seat 0 is the host) and bound to the seat's current task. Rejections fail fast.
 */
export function driveStoryRelayTestSeatCommand(
  state: StoryRelayState,
  seat: number,
  input:
    | { readonly type: 'storyrelay.task.ready.set'; readonly isReady: boolean }
    | { readonly type: 'storyrelay.text.submit'; readonly text: string },
  nowMs: number,
): StoryRelayState {
  const task = getStoryRelayTaskForSeat(state, seat);
  if (task === null) throw new Error(`[FAIL-FAST] Story Relay seat ${seat} has no task`);
  const identity = { roundId: task.roundId, stepIndex: task.stepIndex, chainId: task.chainId };
  const command: StoryRelayCommand = { ...input, ...identity };
  const decision = storyRelayEngine.decide(state, command, {
    actor: { kind: 'user', userId: seat === 0 ? HOST_USER_ID : `u${seat}` },
    controlledSeat: null,
    nowMs,
    commandId: `drive:${input.type}:${nowMs}`,
    randomSeed: `drive:${input.type}:${nowMs}`,
  });
  if (decision.kind === 'reject') {
    throw new Error(`[FAIL-FAST] ${input.type} rejected: ${decision.reason}`);
  }
  return storyRelayEngine.normalize(decision.events.reduce(storyRelayEngine.evolve, state));
}

/**
 * Delivers the system settle at the state's armed deadline (the 5 s ready countdown, or a
 * transition), as the Worker does. Fails fast when nothing is armed.
 */
export function settleStoryRelayTestDeadline(state: StoryRelayState): StoryRelayState {
  const { deadlineAt, phase } = state;
  if (deadlineAt === null) throw new Error(`[FAIL-FAST] Story Relay ${phase} has no deadline`);
  const decision = storyRelayEngine.decide(
    state,
    { type: 'storyrelay.phase.settleExpired' },
    {
      actor: { kind: 'system', effectId: 'effect:test' },
      controlledSeat: null,
      nowMs: deadlineAt,
      commandId: `settle:${deadlineAt}`,
      randomSeed: `settle:${deadlineAt}`,
    },
  );
  if (decision.kind === 'reject') {
    throw new Error(`[FAIL-FAST] storyrelay.phase.settleExpired rejected: ${decision.reason}`);
  }
  return storyRelayEngine.normalize(decision.events.reduce(storyRelayEngine.evolve, state));
}

export const STORYRELAY_REVIEW_ROUNDS: ReviewTestRounds<StoryRelayState> = {
  lobby: () => buildStoryRelayTestState(),
  ended: () => playStoryRelayTestRound(),
  nextRound: (ended) => ({ ...ended, roundNumber: ended.roundNumber + 1 }),
};
