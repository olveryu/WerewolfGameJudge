/** Collection recovery contracts with public engine transitions and controlled transport failures. */

import {
  createPictionaryCommand,
  decidePictionaryCommand,
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryUserSeat,
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_WIDTH,
  type PictionaryCommandInput,
  pictionaryEngine,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, renderHook } from '@testing-library/react';

import { presentRoomGone } from '@/features/room/link/presentRoomCommandFailure';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import {
  claimFinalDrawing,
  DrawingStorageError,
  reconcileFinalDrawings,
} from '@/games/pictionary/services/finalDrawings';
import { pictionaryMediaTransport } from '@/games/pictionary/services/pictionaryMediaTransport';
import { uploadPictionaryReplay } from '@/games/pictionary/services/pictionaryReplayTransport';
import { renderPictionaryDrawing } from '@/games/pictionary/services/renderPictionaryDrawing';
import type { LinkStatus, ReadyLinkSnapshot } from '@/platform/realtime/types';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { playPictionaryTestRound } from '@/test-utils/pictionaryState';
import { rejectedRoomCommand, successfulRoomCommand } from '@/test-utils/roomCommand';
import { handleError } from '@/utils/errorPipeline';

import {
  type PictionaryTaskInput,
  usePictionaryAutoSubmission,
} from '../usePictionaryAutoSubmission';

vi.mock('@/games/pictionary/services/renderPictionaryDrawing', () => ({
  renderPictionaryDrawing: vi.fn(),
}));
vi.mock('@/games/pictionary/services/finalDrawings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/games/pictionary/services/finalDrawings')>()),
  claimFinalDrawing: vi.fn(),
  reconcileFinalDrawings: vi.fn(),
}));
vi.mock('@/games/pictionary/services/pictionaryReplayTransport', () => ({
  uploadPictionaryReplay: vi.fn(),
}));
vi.mock('@/games/pictionary/services/pictionaryMediaTransport', () => ({
  pictionaryMediaTransport: { uploadDrawing: vi.fn() },
}));
vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));
vi.mock('@/features/room/link/presentRoomCommandFailure', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/room/link/presentRoomCommandFailure')>()),
  presentRoomGone: vi.fn(),
}));

function createCollection({
  hasBots = false,
  drawing = false,
}: { readonly hasBots?: boolean; readonly drawing?: boolean } = {}) {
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
  if (drawing) {
    for (let seat = 0; seat < 4; seat++)
      dispatchEngine({ type: 'pictionary.text.submit', text: '题目' }, 'user-0', seat || null);
    const decision = decidePictionaryCommand(
      state,
      { type: 'pictionary.phase.settleExpired' },
      {
        actor: { kind: 'system', effectId: 'timer' },
        controlledSeat: null,
        commandId: 'advance',
        randomSeed: 'next',
        nowMs: state.deadlineAt!,
      },
    );
    if (decision.kind === 'reject') throw new Error(decision.reason);
    state = pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state));
    for (let seat = 0; seat < 4; seat++)
      dispatchEngine({ type: 'pictionary.task.ready.set', isReady: true }, 'user-0', seat || null);
  }
  const collection = state;
  const identity = {
    userId: 'user-0',
    room: {
      roomCode: '2468',
      roomId: 'room-id',
      gameType: 'pictionary' as const,
      hostUserId: 'user-0',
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

const lock = vi.fn(async (_name: string, _options: LockOptions, run: () => Promise<unknown>) =>
  run(),
);
beforeEach(() => {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: lock } });
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
  lock.mockReset();
  vi.mocked(pictionaryMediaTransport.uploadDrawing).mockReset();
  vi.mocked(claimFinalDrawing).mockReset();
  vi.mocked(renderPictionaryDrawing).mockReset();
  vi.useRealTimers();
});

function blockBlankProbes() {
  const probes: AbortSignal[] = [];
  lock.mockImplementation(async (name, options, run) => {
    if (!name.startsWith('relay-editor:')) return run();
    const signal = options.signal!;
    signal.throwIfAborted();
    probes.push(signal);
    await new Promise<void>((resolve) =>
      signal.addEventListener('abort', () => resolve(), { once: true }),
    );
    signal.throwIfAborted();
  });
  return probes;
}

it('reports quota failure and retries the original drawing while sibling seats remain frozen', async () => {
  const fixture = createCollection({ hasBots: true, drawing: true });
  const probes = blockBlankProbes();
  const draft: PictionaryTaskInput = {
    elements: [
      { kind: 'brush', id: 'dot', points: [{ x: 0.5, y: 0.5 }], color: '#171717', width: 5 },
    ],
    redoElements: [],
  };
  fixture.inputs.set(0, draft);
  const quota = new DrawingStorageError(
    [new DOMException('full', 'QuotaExceededError')],
    'Save failed',
  );
  const png = new Blob(['final'], { type: 'image/png' });
  vi.mocked(renderPictionaryDrawing).mockResolvedValue(png);
  let fail = true;
  vi.mocked(claimFinalDrawing).mockImplementation(async (scope, candidate) => {
    if (!candidate) return null;
    if (fail) throw quota;
    return { ...candidate, scope, createdAt: Date.now() };
  });
  vi.mocked(pictionaryMediaTransport.uploadDrawing).mockRejectedValueOnce(
    new TypeError('Failed to fetch'),
  );
  const page = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(probes.length).toBeGreaterThan(0);
  expect(page.result.current.status).toBe('failed');
  expect(handleError).toHaveBeenCalledWith(quota, expect.anything());
  expect(fixture.dispatch).not.toHaveBeenCalled();
  fail = false;
  await act(async () => page.result.current.retry());
  expect(renderPictionaryDrawing).toHaveBeenLastCalledWith(draft.elements);
  expect(pictionaryMediaTransport.uploadDrawing).toHaveBeenCalledOnce();
  expect(page.result.current.status).toBe('retrying');
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  expect(probes.every((signal) => signal.aborted)).toBe(true);
  page.unmount();
});

it('does not start a late blank probe after another drawing failed during preparation', async () => {
  const fixture = createCollection({ hasBots: true, drawing: true });
  fixture.inputs.clear();
  const probes = blockBlankProbes();
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.mocked(claimFinalDrawing).mockImplementation(async (scope) => {
    if (scope.seat === 0)
      throw new DrawingStorageError([new Error('unreadable')], 'Storage failed');
    await blocked;
    return null;
  });
  const page = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(page.result.current.status).toBe('submitting');
  await act(async () => release());
  expect(page.result.current.status).toBe('failed');
  expect(probes).toHaveLength(0);
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

it('backs off without overlapping real submissions or sending a protected blank', async () => {
  const fixture = createCollection({ hasBots: true });
  blockBlankProbes();
  fixture.dispatch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const page = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(page.result.current.status).toBe('retrying');
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(fixture.dispatch).toHaveBeenCalledTimes(2);
  expect(fixture.dispatch.mock.calls[1]).toEqual(fixture.dispatch.mock.calls[0]);
  await act(async () => {
    for (const seat of [1, 2, 3])
      fixture.acknowledge(
        createPictionaryCommand(
          fixture.collection,
          { type: 'pictionary.text.submit', text: '稿件' },
          seat,
        ),
        seat,
      );
  });
  expect(page.result.current.status).toBe('waiting');
  expect(fixture.dispatch).toHaveBeenCalledTimes(2);
});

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
  // Let all four deliveries start before either response fails.
  let release!: () => void;
  const issued = new Promise<void>((resolve) => {
    release = resolve;
  });
  fixture.dispatch
    .mockImplementationOnce(async () => {
      await issued;
      throw new TypeError('Failed to fetch');
    })
    .mockImplementationOnce(async () => {
      await issued;
      return { kind: 'rejected', commandId: 'rejected', reason: 'seat_not_owned' };
    });
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(fixture.dispatch).toHaveBeenCalledTimes(4);
  await act(async () => {
    release();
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

it.each([true, false])(
  'delivers the saved PNG after page loss before commit (reserve receipt seen: %s)',
  async (receiptSeen) => {
    let state = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'settling' } });
    const { hostUserId, roomCode } = state;
    const identity = testIdentity('pictionary', { hostUserId, roomCode });
    const decide = (command: PictionaryPublicCommand, userId: string, commandId: string) => {
      const decision = decidePictionaryCommand(state, command, {
        actor: { kind: 'user', userId },
        controlledSeat: null,
        commandId,
        nowMs: 1_000_000,
        randomSeed: 'refresh',
      });
      if (decision.kind === 'reject')
        return rejectedRoomCommand<PictionaryState>(decision.reason, commandId);
      state = pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state));
      return successfulRoomCommand(state, commandId, 2);
    };
    for (const seat of [1, 2, 3]) {
      const empty = createPictionaryCommand(state, { type: 'pictionary.task.empty.submit' }, seat);
      expect(decide(empty, `u${seat}`, `empty-${seat}`).kind).toBe('committed');
    }
    const original = readyLinkSnapshot(identity, createRoomSnapshot(state, 1));
    let saved: Awaited<ReturnType<typeof claimFinalDrawing>> = null;
    vi.mocked(claimFinalDrawing).mockImplementation(async (scope, candidate) => {
      if (candidate) saved = { ...candidate, scope, createdAt: Date.now() };
      return saved;
    });
    const png = new Blob(['drawing'], { type: 'image/png' });
    const first = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
      original,
      async (command) => {
        expect(saved).toMatchObject({
          png,
          scope: { userId: hostUserId, seat: 0, controlledSeat: null },
        });
        const receipt = decide(command, hostUserId, 'reserve');
        if (!receiptSeen) return { kind: 'cancelled', commandId: 'reserve' };
        return receipt;
      },
    );
    vi.mocked(renderPictionaryDrawing).mockResolvedValueOnce(png);
    if (receiptSeen)
      vi.mocked(pictionaryMediaTransport.uploadDrawing).mockRejectedValueOnce(
        new TypeError('Failed to fetch'),
      );
    const inputs = new Map<number, PictionaryTaskInput>([
      [
        0,
        {
          elements: [
            {
              id: 'stroke',
              kind: 'brush',
              color: '#171717',
              width: 5,
              points: [
                { x: 0, y: 0 },
                { x: 1, y: 1 },
              ],
            },
          ],
          redoElements: [],
        },
      ],
    ]);
    const page = renderHook(() =>
      usePictionaryAutoSubmission(original.room.state, hostUserId, first, inputs),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(first.dispatch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'pictionary.drawing.reserve' }),
      expect.objectContaining({ durable: true }),
    );
    expect(state.reservations).toHaveLength(1);
    if (receiptSeen) {
      expect(pictionaryMediaTransport.uploadDrawing).toHaveBeenCalledWith(
        roomCode,
        state.reservations[0]!.submissionId,
        png,
        null,
        expect.any(AbortSignal),
      );
    }
    page.unmount();

    const reserved = createRoomSnapshot(state, 2);
    const reservation = state.reservations[0]!;
    vi.mocked(pictionaryMediaTransport.uploadDrawing).mockImplementationOnce(async () => {
      const decision = decidePictionaryCommand(
        state,
        {
          type: 'pictionary.drawing.commit',
          submissionId: reservation.submissionId,
          media: {
            objectKey: 'test/drawing.png',
            contentType: 'image/png',
            width: PICTIONARY_DRAWING_WIDTH,
            height: PICTIONARY_DRAWING_HEIGHT,
            byteLength: png.size,
            sha256: 'test-sha',
            replay: null,
          },
        },
        {
          actor: { kind: 'system', effectId: 'media' },
          controlledSeat: null,
          nowMs: 1_000_001,
          commandId: 'commit',
          randomSeed: 'refresh',
        },
      );
      if (decision.kind === 'reject') throw new Error(decision.reason);
      state = pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state));
      return {
        kind: 'committed',
        commandId: 'commit',
        snapshot: createRoomSnapshot(state, 3),
        outcome: { kind: 'success' },
      };
    });
    const restored = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
      readyLinkSnapshot(identity, reserved, { pendingDurableCount: receiptSeen ? 0 : 1 }),
      async (command) => decide(command, hostUserId, 'empty'),
    );
    const fresh = renderHook(() =>
      usePictionaryAutoSubmission(reserved.state, hostUserId, restored, new Map()),
    );
    if (!receiptSeen) {
      expect(restored.dispatch).not.toHaveBeenCalled();
      // The replayed receipt releases the outbox, but cannot restore the first page's PNG.
      await act(async () => restored.publish(readyLinkSnapshot(identity, reserved)));
    }
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fresh.result.current.status).toBe('waiting');
    expect(restored.dispatch).not.toHaveBeenCalled();
    expect(renderPictionaryDrawing).toHaveBeenCalledTimes(1);
    expect(uploadPictionaryReplay).toHaveBeenCalledTimes(receiptSeen ? 1 : 0);
    expect(pictionaryMediaTransport.uploadDrawing).toHaveBeenCalledTimes(receiptSeen ? 2 : 1);
    expect(pictionaryMediaTransport.uploadDrawing).toHaveBeenLastCalledWith(
      roomCode,
      reservation.submissionId,
      png,
      null,
      expect.any(AbortSignal),
    );
    expect(state).toMatchObject({ phase: 'transition', reservations: [] });
    expect(reconcileFinalDrawings).toHaveBeenCalledWith(
      identity.room.roomId,
      hostUserId,
      createRoomSnapshot(state, 3),
    );
    expect(handleError).not.toHaveBeenCalled();
  },
);

it('does not reserve or upload when saving a locked PNG fails', async () => {
  const state = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'settling' } });
  const identity = testIdentity('pictionary', {
    hostUserId: state.hostUserId,
    roomCode: state.roomCode,
  });
  const link = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
    readyLinkSnapshot(identity, createRoomSnapshot(state, 1)),
  );
  vi.mocked(renderPictionaryDrawing).mockResolvedValueOnce(
    new Blob(['final'], { type: 'image/png' }),
  );
  vi.mocked(claimFinalDrawing)
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(
      new DrawingStorageError([new DOMException('full', 'QuotaExceededError')], 'Save failed'),
    );
  const inputs = new Map<number, PictionaryTaskInput>();
  inputs.set(0, {
    elements: [
      { kind: 'brush', id: 'dot', points: [{ x: 0.5, y: 0.5 }], color: '#171717', width: 5 },
    ],
    redoElements: [],
  });
  const { result } = renderHook(() =>
    usePictionaryAutoSubmission(state, state.hostUserId, link, inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(result.current.status).toBe('failed');
  expect(link.dispatch).not.toHaveBeenCalled();
  expect(pictionaryMediaTransport.uploadDrawing).not.toHaveBeenCalled();
  expect(handleError).toHaveBeenCalledTimes(1);
});

it.each(['unreadable', 'missing'])(
  'never sends blank for a reserved drawing when storage is %s',
  async (fault) => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'settling' } });
    const identity = testIdentity('pictionary', {
      hostUserId: state.hostUserId,
      roomCode: state.roomCode,
    });
    const decision = decidePictionaryCommand(
      state,
      createPictionaryCommand(state, { type: 'pictionary.drawing.reserve' }, 0),
      {
        actor: { kind: 'user', userId: state.hostUserId },
        controlledSeat: null,
        commandId: 'reserve',
        nowMs: 1_000_000,
        randomSeed: 'fault',
      },
    );
    if (decision.kind === 'reject') throw new Error(decision.reason);
    const reserved = pictionaryEngine.normalize(
      decision.events.reduce(pictionaryEngine.evolve, state),
    );
    const link = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
      readyLinkSnapshot(identity, createRoomSnapshot(reserved, 2)),
    );
    if (fault === 'unreadable')
      vi.mocked(claimFinalDrawing).mockRejectedValueOnce(
        new DrawingStorageError([new DOMException('denied', 'AbortError')], 'Storage failed'),
      );
    else vi.mocked(claimFinalDrawing).mockResolvedValueOnce(null);
    const { result } = renderHook(() =>
      usePictionaryAutoSubmission(reserved, state.hostUserId, link, new Map()),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.status).toBe('failed');
    expect(link.dispatch).not.toHaveBeenCalled();
    expect(pictionaryMediaTransport.uploadDrawing).not.toHaveBeenCalled();
    expect(handleError).toHaveBeenCalledTimes(1);
  },
);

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
