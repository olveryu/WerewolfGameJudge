/** Game-agnostic post-commit room metadata effects. */

import { z } from 'zod';

import type { Env } from '../../env';
import { createLogger } from '../observability/logger';
import type { roomGameStarts } from './dbSchema';
import type { RoomEffectDirectoryIdentity } from './roomDirectory';
import { assertRoomEffectDirectory } from './roomDirectory';

const log = createLogger('platform-room-effects');

export type PlatformRoomEffect =
  | {
      readonly type: 'platform.room.participantJoined';
      readonly roomCode: string;
      readonly userId: string;
      readonly joinedAtMs: number;
    }
  | {
      readonly type: 'platform.room.gameStarted';
      readonly roomCode: string;
      readonly startedRevision: number;
      readonly startedAtMs: number;
    };

const platformRoomEffectSchema: z.ZodType<PlatformRoomEffect> = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('platform.room.participantJoined'),
    roomCode: z.string().min(1),
    userId: z.string().min(1),
    joinedAtMs: z.number().int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal('platform.room.gameStarted'),
    roomCode: z.string().min(1),
    startedRevision: z.number().int().positive(),
    startedAtMs: z.number().int().nonnegative(),
  }),
]);

interface DerivePlatformEffectsInput {
  readonly roomCode: string;
  readonly actorUserId: string | null;
  readonly commandType: string;
  readonly outcomeKind: 'success' | 'domainRejected';
  readonly previousLifecycle: 'setup' | 'ongoing' | 'ended';
  readonly lifecycle: 'setup' | 'ongoing' | 'ended';
  readonly committedRevision: number;
  readonly nowMs: number;
}

export function derivePlatformRoomEffects(
  input: DerivePlatformEffectsInput,
): readonly PlatformRoomEffect[] {
  if (input.outcomeKind !== 'success') return [];

  const effects: PlatformRoomEffect[] = [];
  if (input.commandType === 'room.seat.take') {
    if (input.actorUserId === null) {
      throw new Error('room.seat.take cannot be committed by a system actor');
    }
    effects.push({
      type: 'platform.room.participantJoined',
      roomCode: input.roomCode,
      userId: input.actorUserId,
      joinedAtMs: input.nowMs,
    });
  }
  if (input.previousLifecycle !== 'ongoing' && input.lifecycle === 'ongoing') {
    effects.push({
      type: 'platform.room.gameStarted',
      roomCode: input.roomCode,
      startedRevision: input.committedRevision,
      startedAtMs: input.nowMs,
    });
  }
  return effects;
}

export function parsePlatformRoomEffect(value: unknown): PlatformRoomEffect {
  return platformRoomEffectSchema.parse(value);
}

export function getPlatformRoomEffectBusinessKey(effect: PlatformRoomEffect): string {
  switch (effect.type) {
    case 'platform.room.participantJoined':
      return `user:${effect.userId}`;
    case 'platform.room.gameStarted':
      return `revision:${effect.startedRevision}`;
  }
  const exhaustive: never = effect;
  return exhaustive;
}

export async function handlePlatformRoomEffect(
  effectId: string,
  effect: PlatformRoomEffect,
  identity: RoomEffectDirectoryIdentity,
  env: Env,
): Promise<void> {
  if (effect.roomCode !== identity.roomCode) {
    throw new Error(`Platform effect ${effectId} room code does not match its room identity`);
  }
  await assertRoomEffectDirectory(env, identity);

  switch (effect.type) {
    case 'platform.room.participantJoined':
      await env.DB.prepare(
        `INSERT INTO room_participants (room_id, user_id, joined_at)
        SELECT id, ?, ?
        FROM rooms
        WHERE id = ? AND code = ? AND creation_id = ?
        ON CONFLICT (room_id, user_id) DO NOTHING`,
      )
        .bind(
          effect.userId,
          new Date(effect.joinedAtMs).toISOString(),
          identity.roomId,
          identity.roomCode,
          identity.creationId,
        )
        .run();
      await assertRoomEffectDirectory(env, identity);
      return;
    case 'platform.room.gameStarted': {
      const gameStart: typeof roomGameStarts.$inferInsert = {
        roomId: identity.roomId,
        startedRevision: effect.startedRevision,
        startedAt: new Date(effect.startedAtMs).toISOString(),
      };
      const result = await env.DB.prepare(
        `INSERT INTO room_game_starts (room_id, started_revision, started_at)
        SELECT id, ?, ?
        FROM rooms
        WHERE id = ? AND code = ? AND creation_id = ?
        ON CONFLICT (room_id, started_revision) DO NOTHING`,
      )
        .bind(
          gameStart.startedRevision,
          gameStart.startedAt,
          gameStart.roomId,
          identity.roomCode,
          identity.creationId,
        )
        .run();
      await assertRoomEffectDirectory(env, identity);
      if (result.meta.changes === 0) {
        log.info('room game start already recorded', {
          effectId,
          roomId: identity.roomId,
          roomCode: identity.roomCode,
          startedRevision: effect.startedRevision,
        });
      }
      return;
    }
  }
  const exhaustive: never = effect;
  return exhaustive;
}
