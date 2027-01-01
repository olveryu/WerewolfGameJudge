import { UnsupportedRoomGameTypeError } from '@/features/room/model/RoomDirectory';
import {
  addRecentRoom,
  checkRecentRoom,
  clearRecentRooms,
  getRecentRooms,
} from '@/features/room/services/recentRooms';
import { requestSpecAt, respondWithJson as queueJson, spyOnApiJson } from '@/test-utils/apiClient';

import { CFRoomDirectoryService } from '../CFRoomDirectoryService';

const TEMPLATE_ROLES = ['wolf', 'seer', 'villager', 'villager'] as const;
const jsonSpy = spyOnApiJson();

function respondWithJson(value: unknown): void {
  queueJson(jsonSpy, value);
}

describe('CFRoomDirectoryService', () => {
  beforeEach(() => {
    jsonSpy.mockReset();
  });

  it('batches distinct lookups once and validates each position independently', async () => {
    const directory = new CFRoomDirectoryService();
    const room = {
      roomCode: '1234',
      roomId: 'room-one',
      gameType: 'werewolf',
      hostUserId: 'host',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    respondWithJson({ rooms: [room, null, room] });
    const results = await Promise.allSettled(
      ['1234', '2345', '3456'].map((code) => directory.getRoom(code)),
    );
    expect(results).toMatchObject([
      { status: 'fulfilled', value: { roomId: 'room-one' } },
      { status: 'fulfilled', value: null },
      { status: 'rejected' },
    ]);
    expect(jsonSpy).toHaveBeenCalledOnce();
    expect(requestSpecAt(jsonSpy, 0)).toMatchObject({
      path: '/room/batch',
      body: { roomCodes: ['1234', '2345', '3456'] },
    });
    respondWithJson({ room: null });
    await expect(directory.getRoom('1234')).resolves.toBeNull();
  });

  it('keeps throttled history entries without retrying or discarding admitted results', async () => {
    const directory = new CFRoomDirectoryService();
    const identities = ['1234', '2345', '3456', '4567', '5678'].map((roomCode) => ({
      roomCode,
      roomId: `room-${roomCode}`,
      gameType: 'werewolf' as const,
    }));
    const owner = 'batch-owner';
    for (const identity of identities) addRecentRoom(owner, identity);
    try {
      const online = {
        ...identities[0],
        hostUserId: 'host',
        createdAt: '2026-01-01T00:00:00.000Z',
      };
      const refusal = { success: false, reason: 'RATE_LIMITED' };
      respondWithJson({ rooms: [online, null, refusal, refusal, refusal] });
      const results = await Promise.allSettled(
        identities.map((identity) => checkRecentRoom(directory, owner, identity)),
      );
      expect(results).toMatchObject([
        { status: 'fulfilled', value: { status: 'online' } },
        { status: 'fulfilled', value: { status: 'offline' } },
        ...identities
          .slice(2)
          .map(() => ({ status: 'rejected', reason: { status: 429, reason: 'RATE_LIMITED' } })),
      ]);
      expect(getRecentRooms(owner).map(({ roomCode }) => roomCode)).toEqual([
        '5678',
        '4567',
        '3456',
        '1234',
      ]);
      expect(jsonSpy).toHaveBeenCalledOnce();
    } finally {
      clearRecentRooms(owner);
    }
  });

  it('sends the creation ID supplied by the room-creation service', async () => {
    respondWithJson({
      room: {
        roomCode: '2345',
        roomId: 'room-id-2345',
        gameType: 'werewolf',
        hostUserId: 'HOST',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    });

    await expect(
      new CFRoomDirectoryService().createRoom({
        expectedHostUserId: 'HOST',
        gameType: 'werewolf',
        config: { templateRoles: TEMPLATE_ROLES },
        creationId: 'creation-id-2345',
      }),
    ).resolves.toMatchObject({ roomCode: '2345', roomId: 'room-id-2345' });

    const spec = requestSpecAt(jsonSpy, 0);
    expect(spec).toMatchObject({
      method: 'POST',
      path: '/room/create',
      auth: 'required',
      idempotent: true,
      body: {
        gameType: 'werewolf',
        config: { templateRoles: TEMPLATE_ROLES },
        creationId: 'creation-id-2345',
      },
    });
    expect(spec.body).not.toHaveProperty('initialState');
    expect(spec.body).not.toHaveProperty('hostUserId');
  });

  it('fails fast when created room identity differs from the authenticated request', async () => {
    respondWithJson({
      room: {
        roomCode: '3456',
        roomId: 'room-id-3456',
        gameType: 'werewolf',
        hostUserId: 'OTHER-HOST',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    });

    await expect(
      new CFRoomDirectoryService().createRoom({
        expectedHostUserId: 'HOST',
        gameType: 'werewolf',
        config: { templateRoles: TEMPLATE_ROLES },
        creationId: 'creation-id-3456',
      }),
    ).rejects.toThrow('/room/create identity does not match');
  });

  it('parses active room metadata without a game state codec', async () => {
    respondWithJson({
      room: {
        roomCode: '5678',
        roomId: 'room-id-5678',
        gameType: 'werewolf',
        hostUserId: 'HOST',
        createdAt: '2026-07-10T12:00:00.000Z',
      },
    });

    await expect(new CFRoomDirectoryService().getRoom('5678')).resolves.toMatchObject({
      roomCode: '5678',
      roomId: 'room-id-5678',
      gameType: 'werewolf',
      hostUserId: 'HOST',
    });
  });

  it('reports a server game ID that this client cannot render', async () => {
    respondWithJson({
      room: {
        roomCode: '5678',
        roomId: 'room-id-5678',
        gameType: 'future-game',
        hostUserId: 'HOST',
        createdAt: '2026-07-10T12:00:00.000Z',
      },
    });

    await expect(new CFRoomDirectoryService().getRoom('5678')).rejects.toBeInstanceOf(
      UnsupportedRoomGameTypeError,
    );
  });
});
