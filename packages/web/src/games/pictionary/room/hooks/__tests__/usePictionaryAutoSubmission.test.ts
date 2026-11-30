/** Collection recovery contracts with public engine transitions and controlled transport failures. */

import {
  createPictionaryCommand,
  decidePictionaryCommand,
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryUserSeat,
  type PictionaryCommandInput,
  pictionaryEngine,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, renderHook } from '@testing-library/react';

import { presentRoomGone } from '@/features/room/link/presentRoomCommandFailure';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import type { LinkStatus, ReadyLinkSnapshot } from '@/platform/realtime/types';
import { readyLinkSnapshot } from '@/test-utils/linkSnapshot';
import { handleError } from '@/utils/errorPipeline';

import {
  type PictionaryTaskInput,
  usePictionaryAutoSubmission,
} from '../usePictionaryAutoSubmission';

vi.mock('@/games/pictionary/services/renderPictionaryDrawing', () => ({
  renderPictionaryDrawing: vi.fn(),
}));
vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));
vi.mock('@/features/room/link/presentRoomCommandFailure', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/room/link/presentRoomCommandFailure')>()),
  presentRoomGone: vi.fn(),
}));

function createCollection({ hasBots = false }: { readonly hasBots?: boolean } = {}) {
  let sequence = 0;
  let state = pictionaryEngine.createInitialState(
    { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4, guessDurationSeconds: null },
    { roomCode: '2468', hostUserId: 'user-0', nowMs: 1_000, commandId: 'create' },
  );
  const dispatchEngine = (
    command: PictionaryCommandInput,
    userId = 'user-0',
    controlledSeat: number | null = null,
  ) => {
    sequence += 1;
    const seat = controlledSeat ?? getPictionaryUserSeat(state, userId) ?? 0;
    const decision = decidePictionaryCommand(state, createPictionaryCommand(state, command, seat), {
      actor: { kind: 'user', userId },
      controlledSeat,
      nowMs: 2_000 + sequence,
      commandId: `command-${sequence}`,
      randomSeed: 'recovery',
    });
    if (decision.kind !== 'commit') throw new Error(decision.reason);
    for (const event of decision.events) state = pictionaryEngine.evolve(state, event);
    state = pictionaryEngine.normalize(state);
  };
  const humanSeats = hasBots ? 1 : 4;
  for (let seat = 0; seat < humanSeats; seat += 1) {
    dispatchEngine(
      { type: 'room.seat.take', seat, profile: { displayName: `玩家${seat}` } },
      `user-${seat}`,
    );
  }
  if (hasBots) dispatchEngine({ type: 'room.seat.fillBots' });
  dispatchEngine({ type: 'pictionary.game.begin' });
  for (let seat = 0; seat < humanSeats; seat += 1)
    dispatchEngine({ type: 'pictionary.task.ready.set', isReady: true }, `user-${seat}`);
  for (let seat = humanSeats; seat < 4; seat += 1)
    dispatchEngine({ type: 'pictionary.task.ready.set', isReady: true }, 'user-0', seat);
  const collection = state;
  const identity = {
    userId: 'user-0',
    room: {
      roomCode: '2468',
      roomId: 'room-id',
      gameType: 'pictionary' as const,
      hostUserId: 'user-0',
      createdAt: new Date(),
    },
  };
  let snapshot: ReadyLinkSnapshot<PictionaryState> = readyLinkSnapshot(
    identity,
    createRoomSnapshot(state, sequence),
  );
  const listeners = new Set<() => void>();
  const publish = () => {
    for (const listener of listeners) listener();
  };
  const acknowledge = (command: PictionaryPublicCommand, controlledSeat: number | null = null) => {
    dispatchEngine(command, 'user-0', controlledSeat);
    snapshot = { ...snapshot, room: createRoomSnapshot(state, sequence) };
    publish();
    return {
      kind: 'committed' as const,
      commandId: `command-${sequence}`,
      snapshot: snapshot.room,
      outcome: { kind: 'success' as const },
    };
  };
  const dispatch = vi.fn<PictionaryRoomSession['dispatch']>(async (command, options) =>
    acknowledge(command, options.controlledSeat),
  );
  const session = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch,
  } as unknown as PictionaryRoomSession;
  const setConnection = (status: LinkStatus) => {
    snapshot = { ...snapshot, status };
    publish();
  };
  const inputs = new Map<number, PictionaryTaskInput>([[0, ' 还没写完\n']]);
  return { collection, session, dispatch, acknowledge, setConnection, inputs };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

it('retains raw text through a transient failure and automatically retries', async () => {
  const fixture = createCollection();
  fixture.dispatch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current.status).toBe('retrying');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_000);
  });
  expect(fixture.dispatch).toHaveBeenCalledTimes(2);
  expect(fixture.dispatch).toHaveBeenLastCalledWith(
    createPictionaryCommand(
      fixture.collection,
      { type: 'pictionary.text.submit', text: ' 还没写完\n' },
      0,
    ),
    expect.objectContaining({ durable: true }),
  );
  expect(result.current.status).toBe('waiting');
  expect(handleError).not.toHaveBeenCalled();
});

it('resumes on an authoritative live connection without a manual retry', async () => {
  const fixture = createCollection();
  fixture.setConnection({ kind: 'waiting', cause: 'offline', attempt: 1, nextRetryAtMs: null });
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  expect(result.current.status).toBe('retrying');
  expect(fixture.dispatch).not.toHaveBeenCalled();
  await act(async () => {
    fixture.setConnection({ kind: 'live' });
  });
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  expect(result.current.status).toBe('waiting');
});

it('accepts a snapshot acknowledgement when the successful HTTP response is lost', async () => {
  const fixture = createCollection();
  fixture.dispatch.mockImplementationOnce(async (command) => {
    fixture.acknowledge(command);
    throw new TypeError('Failed to fetch');
  });
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(result.current.status).toBe('waiting');
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  expect(handleError).not.toHaveBeenCalled();
});

it('reports an explicit domain rejection without retrying indefinitely', async () => {
  const fixture = createCollection();
  fixture.dispatch.mockResolvedValueOnce({
    kind: 'rejected',
    commandId: 'rejected',
    reason: 'pictionary_text_invalid',
  });
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(result.current.status).toBe('failed');
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  expect(handleError).toHaveBeenCalledTimes(1);
});

it('leaves for Home through the room-gone alert when the room no longer exists', async () => {
  const fixture = createCollection();
  fixture.dispatch.mockResolvedValueOnce({
    kind: 'rejected',
    commandId: 'gone',
    reason: 'no_state',
  });
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(result.current.status).toBe('failed');
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  expect(presentRoomGone).toHaveBeenCalledExactlyOnceWith('发送最终内容失败');
  expect(handleError).not.toHaveBeenCalled();
});

it('settles every owned seat and fails on a rejection that follows a retryable failure', async () => {
  const fixture = createCollection({ hasBots: true });
  fixture.dispatch
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce({ kind: 'rejected', commandId: 'rejected', reason: 'seat_not_owned' });
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(result.current.status).toBe('failed');
  expect(fixture.dispatch).toHaveBeenCalledTimes(4);
  expect(handleError).toHaveBeenCalledTimes(1);
  expect(vi.mocked(handleError).mock.calls[0]?.[0]).toEqual(
    new Error('Empty Pictionary task was rejected: seat_not_owned'),
  );
});

it('automatically submits an empty input', async () => {
  const fixture = createCollection();
  fixture.inputs.set(0, '');
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  expect(fixture.dispatch).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'pictionary.task.empty.submit' }),
    expect.objectContaining({ durable: true }),
  );
  expect(result.current.status).toBe('waiting');
});

it('waits for reconnection and retries automatic blank delivery after a network failure', async () => {
  const fixture = createCollection();
  fixture.inputs.clear();
  fixture.setConnection({ kind: 'waiting', cause: 'offline', attempt: 1, nextRetryAtMs: null });
  fixture.dispatch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  expect(fixture.dispatch).not.toHaveBeenCalled();
  await act(async () => {
    fixture.setConnection({ kind: 'live' });
  });
  expect(result.current.status).toBe('retrying');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_000);
  });
  expect(fixture.dispatch).toHaveBeenCalledTimes(2);
  expect(fixture.dispatch).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'pictionary.task.empty.submit' }),
    expect.objectContaining({ durable: true }),
  );
  expect(result.current.status).toBe('waiting');
  expect(handleError).not.toHaveBeenCalled();
});

it('automatically submits blank when a fresh page has no input', async () => {
  const fixture = createCollection();
  fixture.inputs.clear();
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current.status).toBe('waiting');
  expect(fixture.dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'pictionary.task.empty.submit',
      stepIndex: 0,
    }),
    expect.anything(),
  );
});

it('cancels scheduled delivery when the collection owner unmounts', async () => {
  const fixture = createCollection();
  fixture.dispatch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const { unmount } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await Promise.resolve();
  });
  unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
});
