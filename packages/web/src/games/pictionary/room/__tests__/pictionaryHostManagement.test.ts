/**
 * createPictionaryHostManagement task body: the console model is
 * derived from the same lobby start action the panel renders — blocked
 * with the seat reason and a share remedy until the room is full, ready
 * after — and a finished round closes on the shared review.
 */
import {
  createPictionaryCommand,
  decidePictionaryCommand,
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryOccupiedSeatCount,
  getPictionaryUserSeat,
  isPictionaryRoomFull,
  type PictionaryCommandInput,
  pictionaryEngine,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
  createViewProfilesCapability,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import { hostTaskAction } from '@/test-utils/hostTask';
import { playPictionaryTestRound } from '@/test-utils/pictionaryState';

import { createPictionaryHostManagement } from '../pictionaryRoomAdapter';

/** Mirrors the hook's capability assembly: shared setup capabilities + host-only takeover. */
function testCapabilities(input: {
  readonly state: PictionaryState;
  readonly isHost: boolean;
  readonly mySeat: number | null;
  readonly shareRoom: () => void;
}): RoomCapabilities {
  const isLobby = input.state.phase === 'lobby';
  return {
    ...createRoomSetupCapabilities({
      isSetup: isLobby,
      isHost: input.isHost,
      supportsBots: true,
      mySeat: input.mySeat,
      hasOccupiedSeats: getPictionaryOccupiedSeatCount(input.state) > 0,
      isRoomFull: isPictionaryRoomFull(input.state),
      requestTakeSeat: vi.fn(),
      requestMoveSeat: vi.fn(),
      leaveSeat: vi.fn(),
      kickSeat: vi.fn(),
      clearSeats: vi.fn(),
      fillBots: vi.fn(),
      configureGame: vi.fn(),
      shareRoom: input.shareRoom,
    }),
    canViewProfiles: createViewProfilesCapability(isLobby, vi.fn()),
    canTakeOverBots: createBotTakeoverCapability(input.isHost, vi.fn()),
  };
}

function createSession() {
  let sequence = 0;
  let state = pictionaryEngine.createInitialState(
    { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
    { roomCode: '2468', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const dispatch = (command: PictionaryCommandInput) => {
    sequence += 1;
    const seat = getPictionaryUserSeat(state, 'host') ?? 0;
    const decision = decidePictionaryCommand(state, createPictionaryCommand(state, command, seat), {
      actor: { kind: 'user', userId: 'host' },
      controlledSeat: null,
      nowMs: 1000 + sequence,
      commandId: `command-${sequence}`,
      randomSeed: 'next-step',
    });
    if (decision.kind !== 'commit') throw new Error(decision.reason);
    for (const event of decision.events) state = pictionaryEngine.evolve(state, event);
    state = pictionaryEngine.normalize(state);
  };
  return {
    get state(): PictionaryState {
      return state;
    },
    dispatch,
  };
}

function build(state: PictionaryState) {
  const shareRoom = vi.fn();
  const restartRound = vi.fn();
  const capabilities = testCapabilities({ state, isHost: true, mySeat: 0, shareRoom });
  const model = createPictionaryHostManagement({
    state,
    capabilities,
    flight: { isSubmitting: false, pendingActionKey: null },
    startRound: vi.fn(),
    restartRound,
  });
  return { model, shareRoom, restartRound };
}

describe('createPictionaryHostManagement task body', () => {
  it('offers a confirmed restart during editing without an advancement task', async () => {
    const session = createSession();
    session.dispatch({ type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
    session.dispatch({ type: 'room.seat.fillBots' });
    session.dispatch({ type: 'pictionary.game.begin' });
    const { model, restartRound } = build(session.state);
    expect(model.task).toBeNull();
    expect(model.actions.map((action) => action.key)).toEqual(['restart']);
    const action = model.actions[0]!;
    expect(action).toMatchObject({
      key: 'restart',
      category: 'danger',
      state: { kind: 'ready' },
    });
    if (action.state.kind !== 'ready') throw new Error('expected an enabled restart');
    expect(action.confirmation).toMatchObject({ tone: 'danger', confirmLabel: '重新开始' });
    expect(action.confirmation?.body).toContain('不结算完成奖励');
    action.state.onPress();
    expect(restartRound).toHaveBeenCalledOnce();
    expect(restartRound).toHaveBeenCalledWith('restart');
  });

  it('warns that restarting the final transition does not settle rewards', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 3, phase: 'transition' } });
    const action = build(state).model.actions[0];
    if (action?.state.kind !== 'ready') throw new Error('expected an enabled restart');
    expect(action.confirmation?.body).toContain('不结算完成奖励');
  });

  it('blocks game start in a non-full lobby without a remedy action', () => {
    const session = createSession();
    session.dispatch({ type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
    const { model } = build(session.state);
    expect(model.pendingActionKeys).toEqual(['start-game']);
    const step = hostTaskAction(model);
    expect(step).toMatchObject({ key: 'start-game', label: '开始游戏' });
    if (step === null) throw new Error('expected an action task body');
    expect(step.state).toEqual({
      kind: 'blocked',
      reason: '座位尚未坐满（还差 3 人）',
    });
  });

  it('offers game start once every seat is taken', () => {
    const session = createSession();
    session.dispatch({ type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
    session.dispatch({ type: 'room.seat.fillBots' });
    const { model } = build(session.state);
    const step = hostTaskAction(model);
    expect(step).toMatchObject({ key: 'start-game', label: '开始游戏' });
    if (step?.state.kind !== 'ready') throw new Error('expected a ready action task body');
  });

  it('offers only a secondary restart after a finished round; the review is a lookup', () => {
    const { model } = build(playPictionaryTestRound());
    expect(model.actions.map((action) => action.key)).toEqual(['restart']);
    expect(model.task).toEqual({
      kind: 'moves',
      moves: [{ actionKey: 'restart', standing: 'available' }],
    });
    expect(model.pendingActionKeys).toEqual([]);
    const [restart] = model.actions;
    if (restart?.state.kind !== 'ready') throw new Error('expected an enabled restart');
    expect(restart.confirmation?.body).toContain('本局已结算');
  });
});
