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
  REASON_PICTIONARY_TASK_ALREADY_SUBMITTED,
} from '@game-judge/game-engine/games/pictionary/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, render, renderHook } from '@testing-library/react';
import { createElement } from 'react';

import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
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
import {
  createFakeRoomLink,
  enteringLinkSnapshot,
  idleLinkSnapshot,
  readyLinkSnapshot,
  testIdentity,
} from '@/test-utils/linkSnapshot';
import { playPictionaryTestRound } from '@/test-utils/pictionaryState';
import { rejectedRoomCommand, successfulRoomCommand } from '@/test-utils/roomCommand';
import { handleError } from '@/utils/errorPipeline';

import {
  type PictionaryTaskInput,
  usePictionaryAutoSubmission,
} from '../usePictionaryAutoSubmission';

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: () => ({ user: { id: 'user-0' } }) }));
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
    { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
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
  /** The system settle at the armed deadline (the ready countdown or the handoff). */
  const settleAtDeadline = () => {
    const deadlineAt = state.deadlineAt;
    if (deadlineAt === null) throw new Error('Expected an armed deadline');
    const decision = decidePictionaryCommand(
      state,
      { type: 'pictionary.phase.settleExpired' },
      {
        actor: { kind: 'system', effectId: 'timer' },
        controlledSeat: null,
        commandId: `settle-${deadlineAt}`,
        randomSeed: 'next',
        nowMs: deadlineAt,
      },
    );
    if (decision.kind === 'reject') throw new Error(decision.reason);
    state = pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state));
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
  // Every seat done armed the 5 s countdown; its expiry opens the collection.
  settleAtDeadline();
  if (drawing) {
    for (let seat = 0; seat < 4; seat++)
      dispatchEngine({ type: 'pictionary.text.submit', text: '题目' }, 'user-0', seat || null);
    settleAtDeadline();
    for (let seat = 0; seat < 4; seat++)
      dispatchEngine({ type: 'pictionary.task.ready.set', isReady: true }, 'user-0', seat || null);
    settleAtDeadline();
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
  vi.mocked(reconcileFinalDrawings).mockReset();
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

function hostCollection(drawing: boolean) {
  const fixture = createCollection({ hasBots: true, drawing });
  for (const seat of drawing ? [1, 2, 3] : [2, 3]) {
    fixture.acknowledge(
      createPictionaryCommand(fixture.collection, { type: 'pictionary.task.empty.submit' }, seat),
      seat,
    );
  }
  if (drawing) fixture.inputs.clear();
  return fixture;
}

function twoDrawingSeats() {
  const fixture = createCollection({ hasBots: true, drawing: true });
  for (const seat of [2, 3])
    fixture.acknowledge(
      createPictionaryCommand(fixture.collection, { type: 'pictionary.task.empty.submit' }, seat),
      seat,
    );
  for (const seat of [0, 1])
    fixture.inputs.set(seat, {
      elements: [
        {
          kind: 'brush',
          id: `dot-${seat}`,
          points: [{ x: 0.5, y: 0.5 }],
          color: '#171717',
          width: 5,
        },
      ],
      redoElements: [],
    });
  vi.mocked(renderPictionaryDrawing).mockResolvedValue(new Blob(['final'], { type: 'image/png' }));
  return fixture;
}

function commitDrawing(state: PictionaryState, submissionId: string, png: Blob) {
  const decision = decidePictionaryCommand(
    state,
    {
      type: 'pictionary.drawing.commit',
      submissionId,
      media: {
        objectKey: `test/${submissionId}.png`,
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
      commandId: `pictionary-media-commit:${submissionId}`,
      randomSeed: 'recovery',
    },
  );
  if (decision.kind === 'reject') throw new Error(decision.reason);
  return pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state));
}

it.each(['network', 'quota', 'preparing', 'in-flight'])(
  'cancels only ungranted drawing waits on sibling failure: %s',
  async (mode) => {
    const f = twoDrawingSeats();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queued = mode === 'network' || mode === 'quota';
    let blocked = true;
    lock.mockImplementation(async (name, options, run) => {
      if (name.includes('"seat":1') && queued && blocked) {
        options.signal!.addEventListener('abort', release, { once: true });
        await gate;
        options.signal!.throwIfAborted();
      }
      return run();
    });
    const quota = new DrawingStorageError(
      [new DOMException('full', 'QuotaExceededError')],
      'Save failed',
    );
    const saved = new Map<number, Awaited<ReturnType<typeof claimFinalDrawing>>>();
    vi.mocked(claimFinalDrawing).mockImplementation(async (scope, candidate) => {
      if (!candidate) return saved.get(scope.seat) ?? null;
      if (scope.seat === 0 && mode === 'quota' && blocked) throw quota;
      if (scope.seat === 1 && mode === 'preparing') await gate;
      const record = { ...candidate, scope, createdAt: Date.now() };
      saved.set(scope.seat, record);
      return record;
    });
    vi.mocked(pictionaryMediaTransport.uploadDrawing).mockImplementation(
      async (_, submissionId, png, seat) => {
        if (seat === 1 && mode === 'in-flight') {
          await gate;
        }
        if (seat === null && blocked) throw new TypeError('Failed to fetch');
        const state = commitDrawing(f.session.getSnapshot().room!.state, submissionId, png);
        return {
          kind: 'committed',
          commandId: `pictionary-media-commit:${submissionId}`,
          outcome: { kind: 'success' },
          snapshot: createRoomSnapshot(state, 30),
        };
      },
    );
    const page = renderHook(() =>
      usePictionaryAutoSubmission(f.collection, 'user-0', f.session, f.inputs),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(lock).toHaveBeenCalledTimes(2);
    expect(f.session.getSnapshot().room!.state.reservations.some((r) => r.authorSeat === 1)).toBe(
      mode === 'in-flight',
    );
    expect(pictionaryMediaTransport.uploadDrawing).toHaveBeenCalledTimes(
      mode === 'quota' ? 0 : mode === 'in-flight' ? 2 : 1,
    );
    expect(page.result.current.status).toBe(
      !queued ? 'submitting' : mode === 'quota' ? 'failed' : 'retrying',
    );
    if (mode === 'quota') expect(handleError).toHaveBeenCalledWith(quota, expect.anything());
    if (queued) expect(lock.mock.calls[1]![1].signal?.aborted).toBe(true);
    await act(async () => {
      blocked = false;
      release();
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      if (mode === 'quota') page.result.current.retry();
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(page.result.current.status).toBe('waiting');
    expect(f.dispatch.mock.calls.map(([command]) => command.type)).toEqual([
      'pictionary.drawing.reserve',
      'pictionary.drawing.reserve',
    ]);
    const uploads = vi.mocked(pictionaryMediaTransport.uploadDrawing).mock.calls;
    expect(uploads.filter((call) => call[3] === 1)).toHaveLength(1);
    expect(uploads.filter((call) => call[3] === null)).toHaveLength(mode === 'quota' ? 1 : 2);
    expect(new Set(uploads.map((call) => call[1])).size).toBe(2);
  },
);

it.each(['early', 'delayed', 'both', 'wrong owner', 'wrong entry'])(
  'reconciles HTTP before PNG cleanup: %s',
  async (mode) => {
    const f = twoDrawingSeats();
    for (const seat of [0, 1])
      f.acknowledge(
        createPictionaryCommand(f.collection, { type: 'pictionary.drawing.reserve' }, seat),
        seat === 0 ? null : seat,
      );
    const initial = f.session.getSnapshot();
    if (initial.phase !== 'ready') throw new Error('not ready');
    const state = initial.room.state;
    const session = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
      initial,
      f.dispatch,
    );
    const png = new Blob(['final'], { type: 'image/png' });
    let cleaned = false;
    vi.mocked(claimFinalDrawing).mockImplementation(async (scope) =>
      (scope.seat === 0 || mode === 'both') && cleaned
        ? null
        : { scope, png, revision: 1, source: 'other', createdAt: Date.now() },
    );
    vi.mocked(reconcileFinalDrawings).mockImplementationOnce(async (_roomId, _userId, snapshot) => {
      expect(snapshot.revision).toBe(initial.room.revision + (mode === 'both' ? 2 : 1));
      cleaned = true;
      if (mode === 'early') session.publishRoom(snapshot);
    });
    vi.mocked(pictionaryMediaTransport.uploadDrawing).mockImplementation(
      async (_roomCode, submissionId, _png, seat) => {
        if (seat === 1) throw new TypeError('Failed to fetch');
        const sibling = state.reservations.find((item) => item.authorSeat === 1)!;
        const prior = mode === 'both' ? commitDrawing(state, sibling.submissionId, png) : state;
        const committed = commitDrawing(
          prior,
          mode === 'wrong entry' ? sibling.submissionId : submissionId,
          png,
        );
        return {
          kind: 'committed',
          commandId: `pictionary-media-commit:${submissionId}`,
          outcome: { kind: 'success' },
          snapshot: createRoomSnapshot(
            mode === 'wrong owner' ? { ...committed, hostUserId: 'other' } : committed,
            initial.room.revision + (mode === 'both' ? 2 : 1),
          ),
        };
      },
    );
    const page = renderHook(() => usePictionaryAutoSubmission(state, 'user-0', session, f.inputs));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    if (mode === 'wrong owner' || mode === 'wrong entry') {
      expect(cleaned).toBe(false);
      expect(page.result.current.status).toBe('failed');
      expect(handleError).toHaveBeenCalledOnce();
      return;
    }
    expect(cleaned).toBe(true);
    if (mode === 'both') {
      expect(page.result.current.status).toBe('waiting');
      page.unmount();
      const restored = renderHook(() =>
        usePictionaryAutoSubmission(state, 'user-0', session, f.inputs),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(restored.result.current.status).toBe('waiting');
      expect(pictionaryMediaTransport.uploadDrawing).toHaveBeenCalledTimes(2);
      expect(handleError).not.toHaveBeenCalled();
      return;
    }
    expect(page.result.current.status).toBe('retrying');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(
      vi.mocked(pictionaryMediaTransport.uploadDrawing).mock.calls.map((call) => call[3]),
    ).toEqual([null, 1, 1]);
    expect(page.result.current.status).toBe('retrying');
    if (mode === 'delayed') {
      const receipt = vi.mocked(reconcileFinalDrawings).mock.calls[0]![2];
      await act(async () => session.publishRoom(receipt));
      expect(page.result.current.status).toBe('retrying');
    }
    expect(handleError).not.toHaveBeenCalled();
  },
);

it('wakes a remounted missing drawing from the previous PUT, but a separate link needs its own snapshot', async () => {
  const f = hostCollection(true);
  const reserved = f.acknowledge(
    createPictionaryCommand(f.collection, { type: 'pictionary.drawing.reserve' }, 0),
  ).snapshot;
  const state = reserved.state;
  const reservation = state.reservations[0]!;
  const png = new Blob(['final'], { type: 'image/png' });
  const committed = createRoomSnapshot(
    commitDrawing(state, reservation.submissionId, png),
    reserved.revision + 1,
  );
  const initial = f.session.getSnapshot();
  if (initial.phase !== 'ready') throw new Error('Expected ready room');
  const other = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(initial);
  vi.mocked(claimFinalDrawing)
    .mockResolvedValue(null)
    .mockImplementationOnce(async (scope) => ({
      scope,
      png,
      revision: 1,
      source: 'saved',
      createdAt: Date.now(),
    }));
  let release!: () => void;
  const reply = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.mocked(pictionaryMediaTransport.uploadDrawing).mockImplementationOnce(async () => {
    await reply;
    return {
      kind: 'committed',
      commandId: `pictionary-media-commit:${reservation.submissionId}`,
      snapshot: committed,
      outcome: { kind: 'success' },
    };
  });
  const mount = (link: PictionaryRoomSession) =>
    renderHook(() => usePictionaryAutoSubmission(state, 'user-0', link, f.inputs));
  const original = mount(f.session);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(pictionaryMediaTransport.uploadDrawing).toHaveBeenCalledOnce();
  original.unmount();
  const mounted = mount(f.session);
  const separate = mount(other);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(mounted.result.current.status).toBe('failed');
  expect(separate.result.current.status).toBe('failed');
  await act(async () => {
    release();
  });
  expect(mounted.result.current.status).toBe('waiting');
  expect(separate.result.current.status).toBe('failed');
  await act(async () => other.publishRoom(committed));
  expect(separate.result.current.status).toBe('waiting');
  expect(pictionaryMediaTransport.uploadDrawing).toHaveBeenCalledOnce();
});

it.each([true, false])('leaves a frozen probe on reservation (saved PNG: %s)', async (saved) => {
  const fixture = hostCollection(true);
  const probes = blockBlankProbes();
  const png = new Blob(['final'], { type: 'image/png' });
  vi.mocked(claimFinalDrawing).mockResolvedValue(null);
  const page = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(probes).toHaveLength(1);
  if (saved)
    vi.mocked(claimFinalDrawing).mockImplementation(async (scope) => ({
      scope,
      png,
      revision: 1,
      source: 'other',
      createdAt: Date.now(),
    }));
  vi.mocked(pictionaryMediaTransport.uploadDrawing).mockImplementation(async (_, submissionId) => {
    const state = fixture.session.getSnapshot().room!.state;
    const decision = decidePictionaryCommand(
      state,
      {
        type: 'pictionary.drawing.commit',
        submissionId,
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
        randomSeed: 'recovery',
      },
    );
    if (decision.kind === 'reject') throw new Error(decision.reason);
    return {
      kind: 'committed',
      commandId: 'commit',
      outcome: { kind: 'success' },
      snapshot: createRoomSnapshot(
        pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state)),
        30,
      ),
    };
  });
  await act(async () => {
    fixture.acknowledge(
      createPictionaryCommand(fixture.collection, { type: 'pictionary.drawing.reserve' }, 0),
    );
  });
  expect(probes[0]!.aborted).toBe(true);
  expect(fixture.dispatch).not.toHaveBeenCalled();
  if (saved) {
    expect(page.result.current.status).toBe('waiting');
    expect(pictionaryMediaTransport.uploadDrawing).toHaveBeenCalledExactlyOnceWith(
      '2468',
      fixture.session.getSnapshot().room!.state.reservations[0]!.submissionId,
      png,
      null,
      expect.any(AbortSignal),
    );
  } else {
    expect(page.result.current.status).toBe('failed');
    expect(handleError).toHaveBeenCalledWith(
      new Error('Reserved drawing has no local PNG'),
      expect.anything(),
    );
    expect(pictionaryMediaTransport.uploadDrawing).not.toHaveBeenCalled();
  }
});

it.each(['recorded', 'unmount'])(
  'retires an ungranted preparation lock on %s without waiting for the holder',
  async (end) => {
    const fixture = hostCollection(true);
    let queued!: AbortSignal;
    let late!: () => Promise<unknown>;
    lock.mockImplementation(async (_, options, run) => {
      queued = options.signal!;
      late = run;
      await new Promise<void>((resolve) => queued.addEventListener('abort', () => resolve()));
      queued.throwIfAborted();
    });
    const page = renderHook(() =>
      usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
    );
    await act(async () => {
      if (end === 'unmount') page.unmount();
      else
        fixture.acknowledge(
          createPictionaryCommand(fixture.collection, { type: 'pictionary.task.empty.submit' }, 0),
        );
    });
    expect(queued.aborted).toBe(true);
    if (end === 'recorded') expect(page.result.current.status).toBe('waiting');
    await expect(late()).rejects.toBe(queued.reason);
    expect(claimFinalDrawing).not.toHaveBeenCalled();
    expect(fixture.dispatch).not.toHaveBeenCalled();
  },
);

it('resumes a cancelled blank after the failed seat is recorded while another delivery drains', async () => {
  const fixture = createCollection({ hasBots: true });
  fixture.inputs.set(1, '机器人稿');
  const probes = blockBlankProbes();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  fixture.dispatch
    .mockResolvedValueOnce(rejectedRoomCommand(REASON_PICTIONARY_TASK_ALREADY_SUBMITTED))
    .mockImplementationOnce(async (command) => {
      await held;
      return fixture.acknowledge(command, 1);
    });
  const page = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(probes).toHaveLength(2);
  expect(probes.every((probe) => probe.aborted)).toBe(true);
  await act(async () => {
    fixture.acknowledge(
      createPictionaryCommand(
        fixture.collection,
        { type: 'pictionary.text.submit', text: '另一页' },
        0,
      ),
    );
  });
  expect(fixture.dispatch).toHaveBeenCalledTimes(2);
  lock.mockReset();
  await act(async () => release());
  expect(fixture.dispatch.mock.calls.map(([, options]) => options.controlledSeat)).toEqual([
    null,
    1,
    2,
    3,
  ]);
  expect(page.result.current.status).toBe('waiting');
  expect(handleError).not.toHaveBeenCalled();
});

it.each(['before', 'after', 'never'])(
  'reconciles only the rejected seat with entry %s rejection',
  async (order) => {
    const fixture = hostCollection(false);
    const record = () =>
      fixture.acknowledge(
        createPictionaryCommand(
          fixture.collection,
          { type: 'pictionary.text.submit', text: '另一页' },
          0,
        ),
      );
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    lock.mockImplementation(async (_, options, run) => {
      await held;
      options.signal!.throwIfAborted();
      return run();
    });
    fixture.dispatch.mockImplementationOnce(async () => {
      await Promise.resolve();
      if (order === 'before') record();
      return {
        kind: 'rejected',
        reason: REASON_PICTIONARY_TASK_ALREADY_SUBMITTED,
        commandId: 'other',
      };
    });
    const page = renderHook(() =>
      usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => release());
    if (order !== 'before') {
      expect(page.result.current.status).toBe('failed');
      expect(handleError).toHaveBeenCalledOnce();
      expect(fixture.dispatch).toHaveBeenCalledOnce();
      if (order === 'never') return;
      await act(async () => {
        record();
      });
    } else expect(handleError).not.toHaveBeenCalled();
    expect(page.result.current.status).toBe('waiting');
    expect(fixture.dispatch.mock.calls.map(([, options]) => options.controlledSeat)).toEqual([
      null,
      1,
    ]);
  },
);

it('remounts only unfinished seats through idle and entering without reviving the old probe', async () => {
  const fixture = hostCollection(false);
  const identity = testIdentity('pictionary', {
    roomCode: '2468',
    roomId: 'room-id',
    hostUserId: 'user-0',
  });
  const link = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
    readyLinkSnapshot(identity, fixture.session.getSnapshot().room!),
    fixture.dispatch,
  );
  const probes = blockBlankProbes();
  function Collection() {
    usePictionaryAutoSubmission(fixture.collection, identity.userId, link, new Map());
    return null;
  }
  const boundary = {
    room: identity.room,
    session: link,
    onExit: vi.fn(),
    children: () => createElement(Collection),
  };
  render(createElement(RoomEntryBoundary<PictionaryState, PictionaryPublicCommand>, boundary));
  expect(probes).toHaveLength(2);
  await act(async () => link.publish(idleLinkSnapshot({ epoch: 1 })));
  expect(probes.every((signal) => signal.aborted)).toBe(true);
  await act(async () => link.publish(enteringLinkSnapshot(identity, { epoch: 2 })));
  expect(link.dispatch).not.toHaveBeenCalled();
  const winner = fixture.acknowledge(
    createPictionaryCommand(
      fixture.collection,
      { type: 'pictionary.text.submit', text: '另一页' },
      0,
    ),
  );
  lock.mockReset();
  await act(async () => link.publish(readyLinkSnapshot(identity, winner.snapshot, { epoch: 2 })));
  expect(link.dispatch.mock.calls.map(([, options]) => options.controlledSeat)).toEqual([1]);
});

it('backs off a remaining network failure when a competing writer settles the terminal seat', async () => {
  const fixture = hostCollection(false);
  fixture.inputs.set(1, '机器人稿');
  fixture.dispatch
    .mockResolvedValueOnce(rejectedRoomCommand(REASON_PICTIONARY_TASK_ALREADY_SUBMITTED))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const page = renderHook(() =>
    usePictionaryAutoSubmission(fixture.collection, 'user-0', fixture.session, fixture.inputs),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(page.result.current.status).toBe('failed');
  await act(async () => {
    fixture.acknowledge(
      createPictionaryCommand(
        fixture.collection,
        { type: 'pictionary.text.submit', text: '另一页' },
        0,
      ),
    );
  });
  expect(page.result.current.status).toBe('retrying');
  expect(fixture.dispatch).toHaveBeenCalledTimes(2);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(fixture.dispatch.mock.calls.map(([, options]) => options.controlledSeat)).toEqual([
    null,
    1,
    1,
  ]);
  expect(page.result.current.status).toBe('waiting');
});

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
