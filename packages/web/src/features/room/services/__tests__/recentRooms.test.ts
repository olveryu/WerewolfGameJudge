import type { RoomDirectory, RoomRecord } from '@/features/room/model/RoomDirectory';
import {
  addRecentRoom,
  checkRecentRoom,
  clearRecentRooms,
  getRecentRooms,
  RecentRoomIntegrityError,
  removeRecentRoom,
} from '@/features/room/services/recentRooms';
import { storage } from '@/platform/storage/localStorage';

const USER_ID = 'user-1';
const STORAGE_KEY = '@room:recent:user-1';

function room(roomCode: string, roomId = `room-${roomCode}`) {
  return { roomCode, roomId, gameType: 'werewolf' as const };
}

describe('recentRooms', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores five immutable room identities in newest-first order', () => {
    for (const roomCode of ['1234', '2345', '3456', '4567', '5678', '6789']) {
      addRecentRoom(USER_ID, room(roomCode));
    }
    addRecentRoom(USER_ID, room('4567'));

    expect(getRecentRooms(USER_ID).map(({ roomCode }) => roomCode)).toEqual([
      '4567',
      '6789',
      '5678',
      '3456',
      '2345',
    ]);
  });

  it('replaces an older room instance when its public code is reused', () => {
    addRecentRoom(USER_ID, room('1234', 'old-instance'));
    addRecentRoom(USER_ID, { ...room('1234', 'new-instance'), gameType: 'fibking' });

    expect(getRecentRooms(USER_ID)).toEqual([
      { roomCode: '1234', roomId: 'new-instance', gameType: 'fibking' },
    ]);
  });

  it('isolates users and removes one exact room instance', () => {
    addRecentRoom(USER_ID, room('1234'));
    addRecentRoom('user-2', room('2345'));

    removeRecentRoom(USER_ID, 'room-1234');
    expect(getRecentRooms(USER_ID)).toEqual([]);
    expect(getRecentRooms('user-2')).toEqual([room('2345')]);
    clearRecentRooms('user-2');
    expect(getRecentRooms('user-2')).toEqual([]);
  });

  it.each([
    ['an old unversioned array', JSON.stringify(['1234'])],
    ['too many entries', JSON.stringify({ version: 1, rooms: Array(6).fill(room('1234')) })],
    [
      'duplicate room IDs',
      JSON.stringify({
        version: 1,
        rooms: [room('1234', 'same-id'), room('2345', 'same-id')],
      }),
    ],
    [
      'duplicate room codes',
      JSON.stringify({
        version: 1,
        rooms: [room('1234', 'first-id'), room('1234', 'second-id')],
      }),
    ],
    [
      'an invalid game type',
      JSON.stringify({
        version: 1,
        rooms: [{ roomCode: '1234', roomId: 'room-id', gameType: 'unknown' }],
      }),
    ],
  ])('fails fast for %s', (_label, raw) => {
    storage.set(STORAGE_KEY, raw);
    expect(() => getRecentRooms(USER_ID)).toThrow();
  });
});

describe('checkRecentRoom', () => {
  const createdAt = new Date('2026-12-15T12:00:00Z');

  function directory(record: RoomRecord | null | Error): RoomDirectory {
    return {
      createRoom: () => Promise.reject(new Error('not used')),
      getRoom: () => (record instanceof Error ? Promise.reject(record) : Promise.resolve(record)),
    };
  }

  function record(roomCode: string, roomId: string, gameType: RoomRecord['gameType']): RoomRecord {
    return { roomCode, roomId, gameType, hostUserId: 'host', createdAt };
  }

  beforeEach(() => {
    localStorage.clear();
    addRecentRoom(USER_ID, room('2345'));
    addRecentRoom(USER_ID, room('1234'));
  });

  it('reports an online room and keeps it', async () => {
    await expect(
      checkRecentRoom(directory(record('1234', 'room-1234', 'werewolf')), USER_ID, room('1234')),
    ).resolves.toEqual({ status: 'online', createdAt });
    expect(getRecentRooms(USER_ID)).toHaveLength(2);
  });

  it.each([
    ['closed', null],
    ['reused by another room', record('1234', 'room-other', 'werewolf')],
  ])('removes a room whose code is %s', async (_label, found) => {
    await expect(checkRecentRoom(directory(found), USER_ID, room('1234'))).resolves.toEqual({
      status: 'offline',
    });
    expect(getRecentRooms(USER_ID).map(({ roomCode }) => roomCode)).toEqual(['2345']);
  });

  it('keeps the room when the lookup fails', async () => {
    const failure = new Error('network down');
    await expect(checkRecentRoom(directory(failure), USER_ID, room('1234'))).rejects.toBe(failure);
    expect(getRecentRooms(USER_ID)).toHaveLength(2);
  });

  it('rejects a stored room whose live instance is another game', async () => {
    await expect(
      checkRecentRoom(directory(record('1234', 'room-1234', 'fibking')), USER_ID, room('1234')),
    ).rejects.toBeInstanceOf(RecentRoomIntegrityError);
    expect(getRecentRooms(USER_ID)).toHaveLength(2);
  });
});
