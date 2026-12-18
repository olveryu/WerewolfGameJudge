/** Pictionary prompt-first sequence contracts through the public engine transition path. */

import type { CommandContext, CreateGameContext, Decision } from '../../../platform/engine';
import {
  createPictionaryCommand,
  type PictionaryCommandInput,
  type PictionaryInternalCommand,
} from '../commands/types';
import type { PictionaryEvent } from '../domain/events';
import { REASON_PICTIONARY_PHASE_INVALID } from '../domain/reasons';
import { getPictionaryTaskForSeat } from '../domain/visibility';
import type { PictionaryEffect } from '../effects/types';
import {
  decidePictionaryCommand as decideBoundPictionaryCommand,
  pictionaryEngine,
} from '../engine';
import { parsePictionaryState } from '../state/parseState';
import {
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryExpectedKind,
  getPictionaryRelayStepCount,
  isPictionaryFinalStep,
  PICTIONARY_MAX_PLAYERS,
  PICTIONARY_MIN_PLAYERS,
  type PictionaryState,
} from '../state/types';
import { decidePictionaryInput } from './commandBinding';

const CREATE_CONTEXT: CreateGameContext = {
  roomCode: '2468',
  hostUserId: 'user-0',
  nowMs: 1_000,
  commandId: 'create-room',
};

function userContext(userId: string, nowMs = 2_000): CommandContext {
  return {
    actor: { kind: 'user', userId },
    controlledSeat: null,
    nowMs,
    commandId: `${userId}:${nowMs}`,
    randomSeed: 'pictionary-sequence-seed',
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
    randomSeed: 'pictionary-sequence-seed',
  };
}

function applyDecision(
  state: PictionaryState,
  decision: Decision<PictionaryEvent, PictionaryEffect>,
): PictionaryState {
  if (decision.kind !== 'commit') {
    throw new Error(`Expected committed Pictionary decision, received ${decision.reason}`);
  }
  let nextState = state;
  for (const event of decision.events) {
    nextState = pictionaryEngine.evolve(nextState, event);
  }
  const normalized = pictionaryEngine.normalize(nextState);
  expect(JSON.stringify(parsePictionaryState(normalized))).toBe(JSON.stringify(normalized));
  return normalized;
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

/** The settle effect a decision that writes a deadline must carry, pinned to the evolved identity. */
function settleEffectFor(
  state: PictionaryState,
  decision: Decision<PictionaryEvent, PictionaryEffect>,
) {
  if (state.roundId === null) throw new Error('Expected a round');
  if (decision.kind !== 'commit') throw new Error(`Expected a commit, received ${decision.kind}`);
  const phaseChanged = decision.events.find((event) => event.type === 'pictionary.phase.changed');
  if (phaseChanged === undefined) throw new Error('Expected a phase change event');
  return {
    type: 'pictionary.settle.due',
    payload: {
      roundId: state.roundId,
      phaseRevision: state.phaseRevision + 1,
      stepIndex: phaseChanged.stepIndex,
      deadlineAt: phaseChanged.deadlineAt,
    },
  };
}

function createFullLobby(numberOfPlayers = 4): PictionaryState {
  let state = pictionaryEngine.createInitialState(
    {
      ...DEFAULT_PICTIONARY_CONFIG,
      numberOfPlayers,
    },
    CREATE_CONTEXT,
  );
  for (let seat = 0; seat < numberOfPlayers; seat += 1) {
    state = dispatch(
      state,
      { type: 'room.seat.take', seat, profile: { displayName: `玩家 ${seat + 1}` } },
      userContext(`user-${seat}`, 2_000 + seat),
    );
  }
  return state;
}

/** Every seat marks its draft done, arming the 5 s settle countdown of the untimed answering step. */
function readyEverySeat(state: PictionaryState, nowMs = 2_000): PictionaryState {
  let nextState = state;
  for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
    nextState = dispatch(
      nextState,
      { type: 'pictionary.task.ready.set', isReady: true },
      userContext(`user-${seat}`, nowMs),
    );
  }
  return nextState;
}

/**
 * Settles the current deadline as the system. Answering is untimed, so an
 * unarmed answering step first has every seat mark done, which arms the
 * settle countdown that collects.
 */
function expireCurrentPhase(input: PictionaryState): PictionaryState {
  const state =
    input.phase === 'answering' && input.deadlineAt === null ? readyEverySeat(input) : input;
  if (state.deadlineAt === null) {
    throw new Error(`Expected ${state.phase} to have a deadline`);
  }
  return dispatch(
    state,
    { type: 'pictionary.phase.settleExpired' },
    systemContext(state.deadlineAt),
  );
}

function advancePastAnsweringStep(state: PictionaryState): PictionaryState {
  const armedState = readyEverySeat(state);
  const collectedAt = armedState.deadlineAt!;
  const settlingState = expireCurrentPhase(armedState);
  expect(settlingState.phase).toBe('settling');
  let transitionState = settlingState;
  for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
    transitionState = dispatch(
      transitionState,
      { type: 'pictionary.task.empty.submit' },
      userContext(`user-${seat}`, collectedAt + seat + 1),
    );
  }
  expect(transitionState.phase).toBe('transition');
  return expireCurrentPhase(transitionState);
}

describe('Pictionary task sequence', () => {
  it('rejects delayed task commands after an empty submission and later steps', () => {
    let state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0'),
    );
    const delayed = createPictionaryCommand(
      state,
      { type: 'pictionary.text.submit', text: 'old input' },
      0,
    );
    state = expireCurrentPhase(state);
    state = dispatch(state, { type: 'pictionary.task.empty.submit' }, userContext('user-0'));
    expect(state.chains.flatMap((chain) => chain.entries)).toContainEqual(
      expect.objectContaining({ kind: 'missed', authorSeat: 0 }),
    );
    for (let seat = 1; seat < 4; seat++)
      state = dispatch(
        state,
        { type: 'pictionary.task.empty.submit' },
        userContext(`user-${seat}`),
      );
    state = advancePastAnsweringStep(expireCurrentPhase(state));
    state = expireCurrentPhase(state);
    expect(state.stepIndex).toBe(2);
    expect(decideBoundPictionaryCommand(state, delayed, userContext('user-0')).kind).toBe('reject');
  });

  it('restarts incomplete rounds without rewards and clears accepted works', () => {
    let state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0'),
    );
    state = expireCurrentPhase(state);
    state = dispatch(
      state,
      { type: 'pictionary.text.submit', text: 'retained' },
      userContext('user-0'),
    );
    state = dispatch(
      state,
      { type: 'room.profile.update', profile: { displayName: 'new name' } },
      userContext('user-0'),
    );
    const decision = decidePictionaryCommand(
      state,
      { type: 'pictionary.game.restart' },
      userContext('user-0'),
    );
    expect(decision.kind).toBe('commit');
    if (decision.kind !== 'commit') throw new Error(decision.reason);
    expect(decision.effects).toEqual([]);
    state = applyDecision(state, decision);
    expect(state.phase).toBe('lobby');
    expect(state.chains).toEqual([]);
    expect(parsePictionaryState(state)).toEqual(state);
    expect(state.participants).toEqual([]);
  });

  it('preserves paused time and revealed entries and can finish the entire gallery', () => {
    let state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0'),
    );
    for (let step = 0; step < 4; step++) state = advancePastAnsweringStep(state);
    const pauseAt = state.deadlineAt! - 3000;
    state = dispatch(state, { type: 'pictionary.gallery.pause' }, userContext('user-0', pauseAt));
    state = dispatch(
      state,
      { type: 'pictionary.gallery.resume' },
      userContext('user-0', pauseAt + 1000),
    );
    expect(state.deadlineAt).toBe(pauseAt + 4000);
    state = dispatch(state, { type: 'pictionary.gallery.advance' }, userContext('user-0'));
    state = dispatch(state, { type: 'pictionary.gallery.rewind' }, userContext('user-0'));
    expect(state.gallery).toMatchObject({ entryIndex: 0, revealedPosition: 1 });
    state = dispatch(state, { type: 'pictionary.gallery.finish' }, userContext('user-0'));
    expect(state.phase).toBe('ended');
    expect(state.gallery?.revealedPosition).toBe(15);
  });
  it.each(
    Array.from(
      { length: PICTIONARY_MAX_PLAYERS - PICTIONARY_MIN_PLAYERS + 1 },
      (_, index) => index + PICTIONARY_MIN_PLAYERS,
    ),
  )('varies handoff recipients in a %s-player round', (numberOfPlayers) => {
    let state = dispatch(
      createFullLobby(numberOfPlayers),
      { type: 'pictionary.game.begin' },
      userContext('user-0'),
    );
    for (let stepIndex = 0; stepIndex < numberOfPlayers; stepIndex += 1) {
      const restored = parsePictionaryState(JSON.parse(JSON.stringify(state)));
      const tasks = Array.from({ length: numberOfPlayers }, (_, seat) => {
        const task = getPictionaryTaskForSeat(state, seat);
        expect(task).not.toBeNull();
        expect(getPictionaryTaskForSeat(restored, seat)).toEqual(task);
        return task!.chain.id;
      });
      expect(new Set(tasks).size).toBe(numberOfPlayers);
      state = advancePastAnsweringStep(state);
    }
    const recipients = Array.from({ length: numberOfPlayers }, () => new Map<number, number>());
    for (const chain of state.chains) {
      expect(new Set(chain.entries.map((entry) => entry.authorSeat)).size).toBe(numberOfPlayers);
      for (let entryIndex = 1; entryIndex < chain.entries.length; entryIndex += 1) {
        const previousEntry = chain.entries[entryIndex - 1]!;
        const entry = chain.entries[entryIndex]!;
        const handoffRecipients = recipients[previousEntry.authorSeat]!;
        handoffRecipients.set(entry.authorSeat, (handoffRecipients.get(entry.authorSeat) ?? 0) + 1);
      }
    }
    for (const handoffRecipients of recipients) {
      expect(handoffRecipients.size).toBeGreaterThan(1);
      const maximumHandoffs = numberOfPlayers % 2 === 0 ? 1 : 2;
      expect(Math.max(...handoffRecipients.values())).toBeLessThanOrEqual(maximumHandoffs);
    }
  });

  it('preserves current rounds and pending drawings through persistence', () => {
    let state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0'),
    );
    state = expireCurrentPhase(state);
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      state = dispatch(
        state,
        { type: 'pictionary.text.submit', text: `prompt-${seat}` },
        userContext(`user-${seat}`),
      );
    }
    state = expireCurrentPhase(expireCurrentPhase(state));
    state = dispatch(state, { type: 'pictionary.drawing.reserve' }, userContext('user-0'));
    const restored = parsePictionaryState(JSON.parse(JSON.stringify(state)));
    expect(restored).toEqual(state);
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      expect(getPictionaryTaskForSeat(restored, seat)).toEqual(
        getPictionaryTaskForSeat(state, seat),
      );
    }
  });

  it.each([true, false])(
    'settles at reveal and excludes blank-only players (hasContent=%s)',
    (hasContent) => {
      let state = dispatch(
        createFullLobby(),
        { type: 'pictionary.game.begin' },
        userContext('user-0'),
      );
      for (let step = 0; step < 4; step += 1) {
        state = expireCurrentPhase(state);
        for (let seat = 0; seat < 4; seat += 1) {
          const command: PictionaryCommandInput | PictionaryInternalCommand =
            hasContent && step === 0 && seat === 0
              ? { type: 'pictionary.text.submit', text: '画一座山' }
              : { type: 'pictionary.task.empty.submit' };
          const context = userContext(`user-${seat}`, 10_000 + step * 1000 + seat);
          if (step < 3) {
            state = dispatch(state, command, context);
            continue;
          }
          const decision = decidePictionaryCommand(state, command, context);
          if (decision.kind === 'reject') throw new Error(decision.reason);
          expect(decision.effects).toEqual(seat === 3 ? [settleEffectFor(state, decision)] : []);
          state = applyDecision(state, decision);
        }
        const decision = decidePictionaryCommand(
          state,
          { type: 'pictionary.phase.settleExpired' },
          systemContext(state.deadlineAt!),
        );
        if (decision.kind === 'reject') throw new Error(decision.reason);
        // Earlier transitions open the next answering step untimed: nothing to settle.
        expect(decision.effects).toEqual([
          ...(step === 3 ? [settleEffectFor(state, decision)] : []),
          ...(step === 3
            ? [
                {
                  type: 'pictionary.game.completed',
                  payload: {
                    roundId: state.roundId,
                    completedAt: state.deadlineAt,
                    completionVersion: 2,
                    participantUserIds: hasContent ? ['user-0'] : [],
                    history: {
                      practice: false,
                      players: [0, 1, 2, 3].map((seat) => ({
                        seat,
                        userId: `user-${seat}`,
                        role: null,
                        team: null,
                        outcome: null,
                        score: null,
                        details: {
                          textSubmissions: seat === 0 && hasContent ? 1 : 0,
                          drawingSubmissions: 0,
                        },
                      })),
                    },
                    stats: hasContent
                      ? [
                          {
                            userId: 'user-0',
                            gamesPlayed: 1,
                            textSubmissions: 1,
                            drawingSubmissions: 0,
                          },
                        ]
                      : [],
                  },
                },
              ]
            : []),
        ]);
        state = applyDecision(state, decision);
      }
      expect(state.phase).toBe('gallery');
      const decision = decidePictionaryCommand(
        state,
        { type: 'pictionary.phase.settleExpired' },
        systemContext(state.deadlineAt!),
      );
      if (decision.kind === 'reject') throw new Error(decision.reason);
      expect(decision.effects).toEqual([settleEffectFor(state, decision)]);
    },
  );

  it('pauses at each album end until the host advances, including the final album', () => {
    let state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0'),
    );
    for (let step = 0; step < 4; step += 1) state = advancePastAnsweringStep(state);
    for (let chainIndex = 0; chainIndex < 4; chainIndex += 1) {
      expect(state.gallery).toMatchObject({
        chainIndex,
        entryIndex: 0,
        isPlaying: true,
        revealedPosition: chainIndex * 4,
        remainingMs: null,
      });
      for (let entryIndex = 1; entryIndex < 4; entryIndex += 1) state = expireCurrentPhase(state);
      expect(state.gallery).toMatchObject({
        chainIndex,
        entryIndex: 3,
        isPlaying: false,
        revealedPosition: chainIndex * 4 + 3,
        remainingMs: null,
      });
      expect(state.deadlineAt).toBeNull();
      expect(
        decidePictionaryCommand(
          state,
          { type: 'pictionary.phase.settleExpired' },
          systemContext(9_000_000),
        ).kind,
      ).toBe('reject');
      expect(
        decidePictionaryCommand(
          state,
          { type: 'pictionary.gallery.advance' },
          userContext('user-1'),
        ).kind,
      ).toBe('reject');
      state = dispatch(
        state,
        { type: 'pictionary.gallery.advance' },
        userContext('user-0', 10_000_000 + chainIndex),
      );
    }
    expect(state.phase).toBe('ended');
  });

  it('keeps collection open until clients deliver their drafts', () => {
    const state = expireCurrentPhase(
      dispatch(createFullLobby(), { type: 'pictionary.game.begin' }, userContext('user-0', 10_000)),
    );
    expect(state.phase).toBe('settling');
    expect(state.deadlineAt).toBeNull();
    const collected = dispatch(
      state,
      { type: 'pictionary.text.submit', text: ' 还没有写完\n' },
      userContext('user-0', 120_000),
    );
    expect(collected.chains.flatMap((chain) => chain.entries)).toEqual([
      expect.objectContaining({ kind: 'text', text: ' 还没有写完\n' }),
    ]);
  });

  it('alternates text and drawing for one total stage per player', () => {
    expect(
      Array.from({ length: getPictionaryRelayStepCount(4) }, (_, stepIndex) =>
        getPictionaryExpectedKind(stepIndex),
      ),
    ).toEqual(['text', 'drawing', 'text', 'drawing']);
  });

  it.each([4, 5])('marks only the last of %i relay steps as final', (numberOfPlayers) => {
    const config = { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers };
    const finals = Array.from({ length: numberOfPlayers }, (_, stepIndex) =>
      isPictionaryFinalStep({ stepIndex, config }),
    );
    expect(finals).toEqual(
      Array.from({ length: numberOfPlayers }, (_, i) => i === numberOfPlayers - 1),
    );
  });

  it('starts every player with an untimed prompt task', () => {
    const startTime = 10_000;
    const state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0', startTime),
    );

    expect(state.phase).toBe('answering');
    expect(state.stepIndex).toBe(0);
    expect(state.deadlineAt).toBeNull();
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      expect(getPictionaryTaskForSeat(state, seat)).toMatchObject({
        expectedKind: 'text',
        previousEntry: null,
      });
    }
  });

  it('keeps final content out of the relay during the editable answering phase', () => {
    const state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0', 10_000),
    );

    expect(
      decidePictionaryCommand(
        state,
        { type: 'pictionary.text.submit', text: '仍可修改的草稿' },
        userContext('user-0', 11_000),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_PICTIONARY_PHASE_INVALID });
  });

  it('collects final content only after every player marks the local draft ready', () => {
    let state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0', 10_000),
    );

    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      state = dispatch(
        state,
        { type: 'pictionary.task.ready.set', isReady: true },
        userContext(`user-${seat}`, 11_000 + seat),
      );
      expect(state.chains.every((chain) => chain.entries.length === 0)).toBe(true);
    }
    // Every seat done arms the 5 s settle countdown; collection starts at its expiry.
    expect(state).toMatchObject({ phase: 'answering', deadlineAt: 11_003 + 5_000 });
    expect(
      decidePictionaryCommand(
        state,
        { type: 'pictionary.phase.settleExpired' },
        systemContext(11_003 + 4_999),
      ).kind,
    ).toBe('reject');
    state = dispatch(state, { type: 'pictionary.phase.settleExpired' }, systemContext(16_003));
    expect(state.phase).toBe('settling');
    expect(state.readySeats).toEqual([]);

    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      state = dispatch(
        state,
        { type: 'pictionary.text.submit', text: `最终题目 ${seat + 1}` },
        userContext(`user-${seat}`, 12_000 + seat),
      );
    }
    expect(state.phase).toBe('transition');
    expect(state.chains.every((chain) => chain.entries.length === 1)).toBe(true);
  });

  it('keeps readySeats in ascending seat order when players ready out of order', () => {
    let state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0', 10_000),
    );

    state = dispatch(
      state,
      { type: 'pictionary.task.ready.set', isReady: true },
      userContext('user-2', 11_000),
    );
    expect(state.readySeats).toEqual([2]);

    state = dispatch(
      state,
      { type: 'pictionary.task.ready.set', isReady: true },
      userContext('user-0', 11_001),
    );
    expect(state.readySeats).toEqual([0, 2]);

    state = dispatch(
      state,
      { type: 'pictionary.task.ready.set', isReady: true },
      userContext('user-3', 11_002),
    );
    expect(state).toMatchObject({ phase: 'answering', readySeats: [0, 2, 3] });
  });

  it('lets a player resume editing before collection starts', () => {
    let state = dispatch(
      createFullLobby(),
      { type: 'pictionary.game.begin' },
      userContext('user-0', 10_000),
    );

    state = dispatch(
      state,
      { type: 'pictionary.task.ready.set', isReady: true },
      userContext('user-0', 11_000),
    );
    expect(state.readySeats).toEqual([0]);

    state = dispatch(
      state,
      { type: 'pictionary.task.ready.set', isReady: false },
      userContext('user-0', 12_000),
    );
    expect(state).toMatchObject({ phase: 'answering', readySeats: [] });
    expect(state.chains.every((chain) => chain.entries.length === 0)).toBe(true);
  });

  it('cancels the settle countdown on 「继续编辑」 and arms it again once every seat is done', () => {
    let state = readyEverySeat(
      dispatch(createFullLobby(), { type: 'pictionary.game.begin' }, userContext('user-0', 10_000)),
      11_000,
    );
    expect(state).toMatchObject({ phase: 'answering', deadlineAt: 16_000 });

    state = dispatch(
      state,
      { type: 'pictionary.task.ready.set', isReady: false },
      userContext('user-1', 13_000),
    );
    expect(state).toMatchObject({ phase: 'answering', readySeats: [0, 2, 3], deadlineAt: null });
    expect(
      decidePictionaryCommand(
        state,
        { type: 'pictionary.phase.settleExpired' },
        systemContext(16_000),
      ).kind,
    ).toBe('reject');

    state = dispatch(
      state,
      { type: 'pictionary.task.ready.set', isReady: true },
      userContext('user-1', 20_000),
    );
    expect(state).toMatchObject({ phase: 'answering', deadlineAt: 25_000 });
    expect(
      decidePictionaryCommand(
        state,
        { type: 'pictionary.task.ready.set', isReady: false },
        userContext('user-1', 25_000),
      ).kind,
    ).toBe('reject');
    state = dispatch(state, { type: 'pictionary.phase.settleExpired' }, systemContext(25_000));
    expect(state.phase).toBe('settling');
  });

  it.each([4, 5, 8])(
    'gives every album %i distinct participants before the gallery',
    (numberOfPlayers) => {
      let state = dispatch(
        createFullLobby(numberOfPlayers),
        { type: 'pictionary.game.begin' },
        userContext('user-0', 10_000),
      );
      const relayStepCount = getPictionaryRelayStepCount(state.config.numberOfPlayers);
      const visitedChains = new Set<string>();

      for (let stepIndex = 0; stepIndex < relayStepCount; stepIndex += 1) {
        expect(state).toMatchObject({ phase: 'answering', stepIndex });
        const task = getPictionaryTaskForSeat(state, 0);
        expect(task?.expectedKind).toBe(getPictionaryExpectedKind(stepIndex));
        expect(task).not.toBeNull();
        expect(visitedChains.has(task!.chain.id)).toBe(false);
        visitedChains.add(task!.chain.id);
        state = advancePastAnsweringStep(state);
      }

      expect(state.phase).toBe('gallery');
      expect(state.chains).toHaveLength(numberOfPlayers);
      expect(state.chains.every((chain) => chain.entries.length === relayStepCount)).toBe(true);
      expect(
        state.chains.every(
          (chain) =>
            new Set(chain.entries.map((entry) => entry.authorSeat)).size === numberOfPlayers,
        ),
      ).toBe(true);
      expect(state.gallery).toMatchObject({ chainIndex: 0, entryIndex: 0 });

      const galleryEntryCount = state.config.numberOfPlayers * relayStepCount;
      for (let position = 1; position < galleryEntryCount; position += 1) {
        state = dispatch(
          state,
          { type: 'pictionary.gallery.advance' },
          userContext('user-0', 20_000 + position),
        );
        expect(state.gallery).toMatchObject({
          chainIndex: Math.floor(position / relayStepCount),
          entryIndex: position % relayStepCount,
        });
      }

      state = dispatch(
        state,
        { type: 'pictionary.gallery.advance' },
        userContext('user-0', 20_000 + galleryEntryCount),
      );
      expect(state.phase).toBe('ended');
    },
  );
});
