/** Pictionary implicit bot seating and controlled-seat authorization contracts. */

import type { CommandContext, CreateGameContext, Decision } from '../../../platform/engine';
import {
  REASON_CONTROLLED_SEAT_NOT_BOT,
  REASON_NOT_HOST,
  REASON_SEAT_TAKEN,
} from '../../../platform/protocol/reasons';
import { isBotSeat } from '../../../platform/room/seating';
import { type PictionaryCommandInput, type PictionaryInternalCommand } from '../commands/types';
import type { PictionaryEvent } from '../domain/events';
import type { PictionaryEffect } from '../effects/types';
import { pictionaryEngine } from '../engine';
import {
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryExpectedKind,
  getPictionaryOccupiedSeatCount,
  getPictionaryUserSeat,
  type PictionaryState,
} from '../state/types';
import { decidePictionaryInput } from './commandBinding';

const CREATE_CONTEXT: CreateGameContext = {
  roomCode: '2468',
  hostUserId: 'host',
  nowMs: 1_000,
  commandId: 'create-room',
};

function userContext(
  userId: string,
  controlledSeat: number | null = null,
  nowMs = 2_000,
): CommandContext {
  return {
    actor: { kind: 'user', userId },
    controlledSeat,
    nowMs,
    commandId: `${userId}:${controlledSeat ?? 'self'}:${nowMs}`,
    randomSeed: 'pictionary-bot-seed',
  };
}

/** D3: expiry is system-only — the scheduled settle.due delivery's actor. */
let systemCommandNumber = 0;
function systemContext(nowMs = 2_000): CommandContext {
  return {
    actor: { kind: 'system', effectId: 'settle' },
    controlledSeat: null,
    nowMs,
    commandId: `system:${systemCommandNumber++}`,
    randomSeed: 'pictionary-bot-seed',
  };
}

function applyDecision(
  state: PictionaryState,
  decision: Decision<PictionaryEvent, PictionaryEffect>,
): PictionaryState {
  if (decision.kind !== 'commit') {
    throw new Error(`Expected committed Pictionary decision, received ${decision.reason}`);
  }
  return decision.events.reduce(
    (nextState, event) => pictionaryEngine.normalize(pictionaryEngine.evolve(nextState, event)),
    state,
  );
}

function dispatch(
  state: PictionaryState,
  command: PictionaryCommandInput | PictionaryInternalCommand,
  context: CommandContext,
): PictionaryState {
  return applyDecision(state, decidePictionaryCommand(state, command, context));
}

function decidePictionaryCommand(
  state: PictionaryState,
  command: PictionaryCommandInput | PictionaryInternalCommand,
  context: CommandContext,
) {
  return decidePictionaryInput(state, command, context);
}

function createBotRound(): PictionaryState {
  let state = pictionaryEngine.createInitialState(
    { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
    CREATE_CONTEXT,
  );
  state = dispatch(
    state,
    { type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } },
    userContext('host'),
  );
  state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
  return dispatch(state, { type: 'pictionary.game.begin' }, userContext('host'));
}

function collectEverySeat(state: PictionaryState): PictionaryState {
  let nextState = state;
  for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
    nextState = dispatch(
      nextState,
      { type: 'pictionary.task.ready.set', isReady: true },
      userContext('host', seat === 0 && getPictionaryUserSeat(state, 'host') === 0 ? null : seat),
    );
  }
  // Every seat done arms the 5 s settle countdown; its expiry collects.
  if (nextState.deadlineAt === null) throw new Error('Pictionary settle countdown is missing');
  return dispatch(
    nextState,
    { type: 'pictionary.phase.settleExpired' },
    systemContext(nextState.deadlineAt),
  );
}

function advanceToDrawingCollection(state: PictionaryState): PictionaryState {
  let nextState = collectEverySeat(state);
  for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
    nextState = dispatch(
      nextState,
      { type: 'pictionary.text.submit', text: `题目 ${seat + 1}` },
      userContext('host', seat === 0 && getPictionaryUserSeat(state, 'host') === 0 ? null : seat),
    );
  }
  if (nextState.deadlineAt === null) throw new Error('Pictionary transition deadline is missing');
  nextState = dispatch(
    nextState,
    { type: 'pictionary.phase.settleExpired' },
    systemContext(nextState.deadlineAt),
  );
  nextState = collectEverySeat(nextState);
  expect(nextState.phase).toBe('settling');
  expect(getPictionaryExpectedKind(nextState.stepIndex)).toBe('drawing');
  return nextState;
}

function expireCurrentPhase(state: PictionaryState): PictionaryState {
  if (state.deadlineAt === null) throw new Error('Pictionary phase deadline is missing');
  return dispatch(
    state,
    { type: 'pictionary.phase.settleExpired' },
    systemContext(state.deadlineAt),
  );
}

describe('Pictionary bot control', () => {
  it('fills empty lobby seats with bots', () => {
    const state = createBotRound();

    expect(getPictionaryOccupiedSeatCount(state)).toBe(4);
    expect(isBotSeat(state.roster, 1)).toBe(true);
    expect(isBotSeat(state.roster, 0)).toBe(false);
  });

  it('rejects taking a seat held by a bot', () => {
    let state = pictionaryEngine.createInitialState(
      { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
      CREATE_CONTEXT,
    );
    state = dispatch(
      state,
      { type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } },
      userContext('host'),
    );
    state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));

    expect(
      decidePictionaryCommand(
        state,
        { type: 'room.seat.take', seat: 1, profile: { displayName: '客人' } },
        userContext('guest'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_SEAT_TAKEN });
  });

  it('rejects bot filling from a non-host user', () => {
    const state = pictionaryEngine.createInitialState(
      { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
      CREATE_CONTEXT,
    );

    expect(
      decidePictionaryCommand(state, { type: 'room.seat.fillBots' }, userContext('guest')),
    ).toEqual({ kind: 'reject', reason: REASON_NOT_HOST });
  });

  it('clears every seat and bot together', () => {
    let state = pictionaryEngine.createInitialState(
      { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
      CREATE_CONTEXT,
    );
    state = dispatch(
      state,
      { type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } },
      userContext('host'),
    );
    state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
    state = dispatch(state, { type: 'room.seat.clear' }, userContext('host'));

    expect(state.roster).toEqual({});
    expect(getPictionaryOccupiedSeatCount(state)).toBe(0);
  });

  it('allows the host to reserve a drawing for a controlled bot seat', () => {
    const state = advanceToDrawingCollection(createBotRound());
    const decision = decidePictionaryCommand(
      state,
      { type: 'pictionary.drawing.reserve' },
      userContext('host', 1),
    );

    expect(decision).toMatchObject({
      kind: 'commit',
      events: [{ type: 'pictionary.drawing.reserved', reservation: { authorSeat: 1 } }],
    });
  });

  it('rejects controlled bot submissions from a non-host user', () => {
    const decision = decidePictionaryCommand(
      advanceToDrawingCollection(createBotRound()),
      { type: 'pictionary.drawing.reserve' },
      userContext('guest', 1),
    );

    expect(decision).toEqual({ kind: 'reject', reason: REASON_NOT_HOST });
  });

  it('rejects controlling a real player seat', () => {
    const decision = decidePictionaryCommand(
      advanceToDrawingCollection(createBotRound()),
      { type: 'pictionary.drawing.reserve' },
      userContext('host', 0),
    );

    expect(decision).toEqual({ kind: 'reject', reason: REASON_CONTROLLED_SEAT_NOT_BOT });
  });

  it('allows an unseated host to advance an all-bot room after takeover is released', () => {
    let state = pictionaryEngine.createInitialState(
      { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
      CREATE_CONTEXT,
    );
    state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
    state = dispatch(state, { type: 'pictionary.game.begin' }, userContext('host'));
    expect(state.deadlineAt).toBeNull();

    state = collectEverySeat(state);
    expect(state.phase).toBe('settling');
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      state = dispatch(state, { type: 'pictionary.task.empty.submit' }, userContext('host', seat));
    }
    expect(state.phase).toBe('transition');
    state = expireCurrentPhase(state);

    expect(state.phase).toBe('answering');
    expect(state.stepIndex).toBe(1);
    expect(getPictionaryExpectedKind(state.stepIndex)).toBe('drawing');
  });
});
