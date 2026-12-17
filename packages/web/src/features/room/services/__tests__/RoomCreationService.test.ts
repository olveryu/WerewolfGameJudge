import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';

import { ROOM_CREATION_INTENTS_KEY } from '@/config/storageKeys';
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
import { storage } from '@/platform/storage/localStorage';

const REQUEST: RoomCreationRequest = {
  expectedHostUserId: 'host-user',
  gameType: 'fibking',
  config: { numberOfPlayers: 8 },
};

const ROOM: RoomRecord = {
  roomCode: '2345',
  roomId: 'room-id-2345',
  gameType: 'fibking',
  hostUserId: 'host-user',
  createdAt: new Date('2026-07-15T00:00:00.000Z'),
};

function createHarness() {
  const createRoom = vi.fn<(...args: [RoomCreationTransportRequest]) => Promise<RoomRecord>>();
  const getOrCreate = vi.fn<(...args: [string]) => string>().mockReturnValue('creation-id-1');
  const complete = vi.fn<RoomCreationIntentRepository['complete']>();
  const directory: RoomDirectory = {
    createRoom,
    getRoom: vi.fn(),
  };
  const intentStore: RoomCreationIntentRepository = { getOrCreate, complete };
  return {
    service: new RoomCreationService(directory, intentStore),
    createRoom,
    getOrCreate,
    complete,
  };
}

describe('RoomCreationService', () => {
  afterEach(() => storage.remove(ROOM_CREATION_INTENTS_KEY));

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
      const first = new RoomCreationService(directory, new RoomCreationIntentStore());
      const second = new RoomCreationService(directory, new RoomCreationIntentStore());
      const late = first.createRoom(REQUEST);
      await expect(second.createRoom(REQUEST)).resolves.toEqual(ROOM);
      expect(createRoom.mock.calls[0]).toEqual(createRoom.mock.calls[1]);
      const store = new RoomCreationIntentStore();
      const key = canonicalJson(REQUEST);
      const replacement = store.getOrCreate(key);
      expect(replacement).not.toBe(createRoom.mock.calls[0]?.[0].creationId);
      const independent = store.getOrCreate('independent');
      release();
      if (outcome === 'terminal rejection') await expect(late).rejects.toBe(rejected);
      else await expect(late).resolves.toEqual(ROOM);
      expect(store.getOrCreate(key)).toBe(replacement);
      expect(store.getOrCreate('independent')).toBe(independent);
    },
  );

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

    expect(harness.createRoom).toHaveBeenCalledTimes(1);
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
