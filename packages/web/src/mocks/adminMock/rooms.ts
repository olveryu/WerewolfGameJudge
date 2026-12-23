/**
 * Local mock of the admin rooms directory and each room's players. Kept apart from the mock state
 * so that browser tests can serve the same rooms without loading the app's runtime modules.
 */
import type { AdminRoom, AdminRoomPlayer } from '@/features/admin/model/adminContracts';

import {
  DIAGNOSED_CREATED_AT,
  DIAGNOSED_PLAYERS,
  DIAGNOSED_ROOM_CODE,
  DIAGNOSED_ROOM_ID,
} from './roomDiagnostics';

/** The rooms directory, its times counted back from `now`. */
export function createMockRooms(now: number): AdminRoom[] {
  const timestamp = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  return [
    {
      id: DIAGNOSED_ROOM_ID,
      code: DIAGNOSED_ROOM_CODE,
      gameType: 'drawbluff',
      status: 'active',
      reconciliationAttemptCount: 0,
      reconcileAfter: null,
      lastError: null,
      hostUserId: 'u-host-linjian',
      hostName: '林间听雨（房主）',
      hostCountry: 'CN',
      gamesStarted: 2,
      lastStartedAt: new Date(DIAGNOSED_CREATED_AT + 31 * 60_000).toISOString(),
      participantCount: 7,
      createdAt: new Date(DIAGNOSED_CREATED_AT).toISOString(),
    },
    {
      id: 'room-local-1001',
      code: '1001',
      gameType: 'werewolf',
      status: 'active',
      reconciliationAttemptCount: 0,
      reconcileAfter: null,
      lastError: null,
      hostUserId: 'user-local-1001',
      hostName: '林间听雨',
      hostCountry: 'CN',
      gamesStarted: 5,
      lastStartedAt: timestamp(35),
      participantCount: 7,
      createdAt: timestamp(95),
    },
    {
      id: 'room-local-1002',
      code: '1002',
      gameType: 'fibking',
      status: 'creating',
      reconciliationAttemptCount: 1,
      reconcileAfter: timestamp(-5),
      lastError: null,
      hostUserId: 'user-local-1002',
      hostName: '纸飞机',
      hostCountry: 'TW',
      gamesStarted: 0,
      lastStartedAt: null,
      participantCount: 3,
      createdAt: timestamp(12),
    },
    {
      id: 'room-local-1003',
      code: '1003',
      gameType: 'undercover',
      status: 'failed',
      reconciliationAttemptCount: 3,
      reconcileAfter: timestamp(30),
      lastError: 'Durable Object 初始化暂时失败（本地示例）',
      hostUserId: 'user-local-1003',
      hostName: '周末玩家',
      hostCountry: 'US',
      gamesStarted: 0,
      lastStartedAt: null,
      participantCount: 1,
      createdAt: timestamp(55),
    },
  ];
}

/** Each listed room's players, their times counted back from `now`. */
export function createMockRoomPlayers(now: number): Record<string, AdminRoomPlayer[]> {
  const timestamp = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  return {
    [DIAGNOSED_ROOM_CODE]: DIAGNOSED_PLAYERS.map((player, index) => ({
      userId: player.userId,
      displayName: player.displayName,
      lastCountry: 'CN',
      lastColo: ['HKG', 'NRT', 'HKG', 'SIN', 'HKG', 'LAX', 'HKG'][index] ?? 'HKG',
      createdAt: new Date(DIAGNOSED_CREATED_AT - 86400000 * (index + 3)).toISOString(),
      joinedAt: new Date(DIAGNOSED_CREATED_AT + index * 23_000).toISOString(),
      level: [18, 9, 6, 12, 3, 1, 7][index] ?? 1,
      xp: [1260, 540, 300, 810, 90, 0, 400][index] ?? 0,
      gamesPlayed: [84, 31, 17, 46, 5, 0, 22][index] ?? 0,
    })),
    '1001': [
      {
        userId: 'user-local-1001',
        displayName: '林间听雨',
        lastCountry: 'CN',
        lastColo: 'HKG',
        createdAt: timestamp(60 * 24 * 45),
        joinedAt: timestamp(90),
        level: 18,
        xp: 1260,
        gamesPlayed: 84,
      },
      {
        userId: 'user-local-1002',
        displayName: '纸飞机',
        lastCountry: 'TW',
        lastColo: 'TPE',
        createdAt: timestamp(60 * 24 * 20),
        joinedAt: timestamp(75),
        level: 7,
        xp: 390,
        gamesPlayed: 21,
      },
      {
        userId: 'user-local-1004',
        displayName: null,
        lastCountry: null,
        lastColo: null,
        createdAt: timestamp(60 * 24 * 2),
        joinedAt: timestamp(68),
        level: 1,
        xp: 0,
        gamesPlayed: 0,
      },
    ],
  };
}
