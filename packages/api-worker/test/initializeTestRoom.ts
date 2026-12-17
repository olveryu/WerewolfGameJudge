/** Exercise the real creating → initialized → active sequence with a test-selected locator. */
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import { env } from 'cloudflare:test';

import { activateRoomCreation, findRoomByCreationId } from '../src/platform/room/roomDirectory';
import type { GameRoomStub } from '../src/platform/room/roomStub';
import type { InitializeRoomCommand, InitializeRoomResult } from '../src/platform/room/types';

export async function initializeTestRoom(
  stub: GameRoomStub,
  command: InitializeRoomCommand,
): Promise<InitializeRoomResult> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO rooms (
      id, code, game_type, host_user_id, creation_id, config_json, status,
      reconcile_after, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'creating', ?, ?, ?)
    ON CONFLICT(id) DO NOTHING`,
  )
    .bind(
      command.roomId,
      command.roomCode,
      command.gameType,
      command.hostUserId,
      command.creationId,
      canonicalJson(command.config),
      now,
      now,
      now,
    )
    .run();
  const room = await findRoomByCreationId(env, command.creationId);
  if (room === null) throw new Error('Missing test room claim');
  const result = await stub.initializeRoom(command);
  if (result.success && !(await activateRoomCreation(env, room, Date.now()))) {
    throw new Error('Test room expired during creation');
  }
  return result;
}
