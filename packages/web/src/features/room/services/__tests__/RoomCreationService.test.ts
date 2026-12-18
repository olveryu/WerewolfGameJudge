import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import { REASON_ROOM_AUTHORITY_LOST } from '@game-judge/game-engine/platform/protocol/reasons';
import { IDBFactory } from 'fake-indexeddb';

import type {
  RoomCreationRequest,
  RoomCreationTransportRequest,
  RoomDirectory,
  RoomRecord,
} from '@/features/room/model/RoomDirectory';
import {
  type RoomCreationIntentRepository,
  RoomCreationIntentStore,
} from '@/features/room/services/RoomCreationIntentStore';
import { RoomCreationService } from '@/features/room/services/RoomCreationService';
import type { AuthSession } from '@/platform/auth/AuthSession';
import { ApiError } from '@/platform/http/ApiError';
import { isAbortError } from '@/utils/errorUtils';

const REQUEST: RoomCreationRequest = {
  expectedHostUserId: 'host-user',
  gameType: 'fibking',
  config: { numberOfPlayers: 8 },
};

const SESSION: AuthSession = { userId: REQUEST.expectedHostUserId, initialUser: null };
const auth = { getAuthSession: () => SESSION };

const ROOM: RoomRecord = {
  roomCode: '2345',
  roomId: 'room-id-2345',
  gameType: 'fibking',
  hostUserId: 'host-user',
  createdAt: new Date('2026-07-15T00:00:00.000Z'),
};

function createHarness() {
  const getAuthSession = vi.fn<() => AuthSession | null>().mockReturnValue(SESSION);
  const createRoom = vi.fn<(...args: [RoomCreationTransportRequest]) => Promise<RoomRecord>>();
  const getOrCreate = vi
    .fn<RoomCreationIntentRepository['getOrCreate']>()
    .mockResolvedValue('creation-id-1');
  const complete = vi.fn<RoomCreationIntentRepository['complete']>();
  const directory: RoomDirectory = {
    createRoom,
    getRoom: vi.fn(),
  };
  const intentStore: RoomCreationIntentRepository = { getOrCreate, complete };
  return {
    service: new RoomCreationService(directory, intentStore, { getAuthSession }),
    getAuthSession,
    createRoom,
    getOrCreate,
    complete,
  };
}

describe('RoomCreationService', () => {
  beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()));
  afterEach(() => vi.unstubAllGlobals());

  it.each(['success', 'terminal rejection'])(
    'preserves a late %s after another instance completes the intent',
    async (outcome) => {
      let release!: () => void;
      const delay = new Promise<void>((resolve) => {
        release = resolve;
      });
      const rejected = Object.assign(new Error('conflict'), { status: 409 });
      const createRoom = vi
        .fn<RoomDirectory['createRoom']>()
        .mockImplementationOnce(async () => {
          await delay;
          if (outcome === 'terminal rejection') throw rejected;
          return ROOM;
        })
        .mockResolvedValueOnce(ROOM);
      const directory = { createRoom, getRoom: vi.fn() };
      const first = new RoomCreationService(directory, new RoomCreationIntentStore(), auth);
      const second = new RoomCreationService(directory, new RoomCreationIntentStore(), auth);
      const late = first.createRoom(REQUEST);
      await vi.waitFor(() => expect(createRoom).toHaveBeenCalledTimes(1));
      await expect(second.createRoom(REQUEST)).resolves.toEqual(ROOM);
      expect(createRoom.mock.calls[0]).toEqual(createRoom.mock.calls[1]);
      const store = new RoomCreationIntentStore();
      const key = canonicalJson(REQUEST);
      const replacement = await store.getOrCreate(key);
      expect(replacement).not.toBe(createRoom.mock.calls[0]?.[0].creationId);
      const independent = await store.getOrCreate('independent');
      release();
      if (outcome === 'terminal rejection') await expect(late).rejects.toBe(rejected);
      else await expect(late).resolves.toEqual(ROOM);
      await expect(store.getOrCreate(key)).resolves.toBe(replacement);
      await expect(store.getOrCreate('independent')).resolves.toBe(independent);
    },
  );

  it.each([null, { ...SESSION, userId: 'other' }])(
    'rejects a missing or mismatched session before accessing storage',
    async (session) => {
      const harness = createHarness();
      harness.getAuthSession.mockReturnValue(session);
      await expect(harness.service.createRoom(REQUEST)).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(harness.getOrCreate).not.toHaveBeenCalled();
      expect(harness.createRoom).not.toHaveBeenCalled();
    },
  );

  it.each([null, { ...SESSION, userId: 'other' }, { ...SESSION }])(
    'keeps the original pending ID when the session changes during recovery: %j',
    async (replacement) => {
      const store = new RoomCreationIntentStore();
      const createRoom = vi
        .fn<RoomDirectory['createRoom']>()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(ROOM);
      let current: AuthSession | null = SESSION;
      const service = new RoomCreationService({ createRoom, getRoom: vi.fn() }, store, {
        getAuthSession: () => current,
      });
      await expect(service.createRoom(REQUEST)).rejects.toThrow('Failed to fetch');
      const retry = service.createRoom(REQUEST);
      current = replacement;
      await expect(retry).rejects.toMatchObject({ name: 'AbortError' });
      expect(createRoom).toHaveBeenCalledTimes(1);
      current = { ...SESSION };
      await expect(service.createRoom(REQUEST)).resolves.toEqual(ROOM);
      expect(createRoom.mock.calls[1]).toEqual(createRoom.mock.calls[0]);
    },
  );

  it('separates a new login from the old flight and keeps merging within the new session', async () => {
    const harness = createHarness();
    let release!: (id: string) => void;
    harness.getOrCreate.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const old = harness.service.createRoom(REQUEST);
    harness.getAuthSession.mockReturnValue({ ...SESSION });
    let finish!: (room: RoomRecord) => void;
    harness.createRoom.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const fresh = harness.service.createRoom(REQUEST);
    release('creation-id-1');
    await expect(old).rejects.toMatchObject({ name: 'AbortError' });
    expect(harness.complete).not.toHaveBeenCalled();
    const joined = harness.service.createRoom(REQUEST);
    finish(ROOM);
    await expect(Promise.all([fresh, joined])).resolves.toEqual([ROOM, ROOM]);
    expect(harness.getOrCreate).toHaveBeenCalledTimes(2);
    expect(harness.createRoom).toHaveBeenCalledTimes(1);
    expect(harness.complete).toHaveBeenCalledTimes(1);
  });

  it('runs one in-flight creation for equal canonical requests', async () => {
    const harness = createHarness();
    let resolveDirectory: ((room: RoomRecord) => void) | undefined;
    harness.createRoom.mockReturnValue(
      new Promise((resolve) => {
        resolveDirectory = resolve;
      }),
    );

    const first = harness.service.createRoom(REQUEST);
    const second = harness.service.createRoom({ ...REQUEST, config: { numberOfPlayers: 8 } });

    expect(harness.createRoom).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(harness.createRoom).toHaveBeenCalledTimes(1));
    expect(harness.createRoom).toHaveBeenCalledWith({ ...REQUEST, creationId: 'creation-id-1' });
    if (resolveDirectory === undefined) throw new Error('Missing room-directory resolver');
    resolveDirectory(ROOM);

    await expect(Promise.all([first, second])).resolves.toEqual([ROOM, ROOM]);
    expect(harness.complete).toHaveBeenCalledTimes(1);
    expect(harness.complete).toHaveBeenCalledWith(canonicalJson(REQUEST), 'creation-id-1');
  });

  it('reuses the persisted creation ID after an unknown delivery failure', async () => {
    const harness = createHarness();
    harness.createRoom
      .mockRejectedValueOnce(Object.assign(new Error('unavailable'), { status: 503 }))
      .mockResolvedValueOnce(ROOM);

    await expect(harness.service.createRoom(REQUEST)).rejects.toThrow('unavailable');
    expect(harness.complete).not.toHaveBeenCalled();
    await expect(harness.service.createRoom(REQUEST)).resolves.toEqual(ROOM);

    expect(harness.createRoom).toHaveBeenNthCalledWith(1, {
      ...REQUEST,
      creationId: 'creation-id-1',
    });

    expect(harness.createRoom).toHaveBeenNthCalledWith(2, {
      ...REQUEST,
      creationId: 'creation-id-1',
    });
    expect(harness.complete).toHaveBeenCalledWith(canonicalJson(REQUEST), 'creation-id-1');
  });

  it('keeps unknown results until authority loss, then waits for a new user request', async () => {
    const lost = new ApiError({
      kind: 'http',
      path: '/room/create',
      status: 409,
      reason: REASON_ROOM_AUTHORITY_LOST,
    });
    const createRoom = vi
      .fn<RoomDirectory['createRoom']>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce({ status: 429 })
      .mockRejectedValueOnce({ status: 503 })
      .mockRejectedValueOnce({ status: 500 })
      .mockRejectedValueOnce(lost)
      .mockResolvedValueOnce(ROOM);
    const create = () =>
      new RoomCreationService(
        { createRoom, getRoom: vi.fn() },
        new RoomCreationIntentStore(),
        auth,
      ).createRoom(REQUEST);
    for (let attempt = 0; attempt < 4; attempt += 1) await expect(create()).rejects.toBeDefined();
    await expect(create()).rejects.toBe(lost);
    expect(createRoom).toHaveBeenCalledTimes(5);
    const ids = createRoom.mock.calls.map(([request]) => request.creationId);
    expect(new Set(ids).size).toBe(1);
    await expect(create()).resolves.toEqual(ROOM);
    expect(createRoom.mock.calls[5]?.[0].creationId).not.toBe(ids[0]);
  });

  it('surfaces a storage abort rather than treating it as navigation cancellation', async () => {
    const harness = createHarness();
    const abort = new DOMException('Failed to persist', 'AbortError');
    harness.getOrCreate.mockRejectedValue(abort);
    const failure = await harness.service.createRoom(REQUEST).catch((error: unknown) => error);
    expect(failure).toMatchObject({ errors: [abort] });
    expect(isAbortError(failure)).toBe(false);
    expect(harness.createRoom).not.toHaveBeenCalled();
  });

  it('distinguishes acknowledged creation and preserves both failures on rejected cleanup', async () => {
    const harness = createHarness();
    const cleanup = new Error('write failed');
    const rejected = Object.assign(new Error('conflict'), { status: 409 });
    harness.complete.mockRejectedValue(cleanup);
    harness.createRoom.mockResolvedValueOnce(ROOM).mockRejectedValueOnce(rejected);
    await expect(harness.service.createRoom(REQUEST)).rejects.toMatchObject({
      message: '房间 2345 已创建，但未能清理本地记录。请勿重复创建。',
      errors: [cleanup],
    });
    await expect(harness.service.createRoom(REQUEST)).rejects.toMatchObject({
      errors: [rejected, cleanup],
    });
  });
  it('removes a terminal rejected intent before surfacing the error', async () => {
    const harness = createHarness();
    harness.createRoom.mockRejectedValue(
      Object.assign(new Error('invalid config'), { status: 400 }),
    );

    await expect(harness.service.createRoom(REQUEST)).rejects.toThrow('invalid config');
    expect(harness.complete).toHaveBeenCalledWith(canonicalJson(REQUEST), 'creation-id-1');
  });

  it('fails fast when the transport returns another room identity', async () => {
    const harness = createHarness();
    harness.createRoom.mockResolvedValue({ ...ROOM, gameType: 'werewolf' });

    await expect(harness.service.createRoom(REQUEST)).rejects.toThrow(
      'does not match its creation request',
    );
    expect(harness.complete).not.toHaveBeenCalled();
  });
});
