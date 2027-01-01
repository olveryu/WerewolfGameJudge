/** Platform room effect derivation and D1 idempotency contracts. */

import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { derivePlatformRoomEffects, handlePlatformRoomEffect } from '../platformEffects';
import { findActiveRoom, findActiveRooms } from '../roomDirectory';

const ROOM_CODE = '4444';
let roomId: string;

function identity() {
  return { roomCode: ROOM_CODE, roomId, creationId: 'platform-effect-creation' };
}

async function readStarts(): Promise<unknown[]> {
  const starts = await env.DB.prepare(
    `SELECT started_revision, started_at
    FROM room_game_starts WHERE room_id = ? ORDER BY started_revision`,
  )
    .bind(roomId)
    .all();
  return starts.results;
}

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(async () => {
  roomId = env.GAME_ROOM.newUniqueId().toString();
  await env.DB.prepare('DELETE FROM room_game_starts').run();
  await env.DB.prepare('DELETE FROM room_participants').run();
  await env.DB.prepare('DELETE FROM rooms').run();
  await env.DB.prepare(
    `INSERT INTO rooms (
      id, code, game_type, host_user_id, creation_id, config_json, status,
      created_at, updated_at
    ) VALUES (?, ?, 'werewolf', 'host-1', 'platform-effect-creation', '{}',
      'active', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  )
    .bind(roomId, ROOM_CODE)
    .run();
});

it.each([4, 500])('bounds five directory lookups with %i other rooms', async (count) => {
  const insert = env.DB.prepare(`INSERT INTO rooms (
    id, code, game_type, host_user_id, creation_id, config_json, status, created_at, updated_at
  ) VALUES (?, ?, 'werewolf', 'host-1', ?, '{}', 'active',
    '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`);
  for (let start = 0; start < count; start += 50) {
    await env.DB.batch(
      Array.from({ length: Math.min(count - start, 50) }, (_, offset) => {
        const code = String(1000 + start + offset);
        return insert.bind(env.GAME_ROOM.newUniqueId().toString(), code, `lookup-${code}`);
      }),
    );
  }
  const measured = createRowCountingDb(env.DB);
  const bindings = { ...env, DB: measured.db };
  const codes = ['1003', ROOM_CODE, '1000', '1001', '1002'];
  const singles = await Promise.all(codes.map((code) => findActiveRoom(bindings, code)));
  const reads = measured.counts.rowsRead;
  measured.reset();
  expect(await findActiveRooms(bindings, codes)).toEqual(singles);
  expect(measured.counts.rowsWritten).toBe(0);
  // One unique-code index probe and one table row per requested room.
  expect(measured.counts.rowsRead).toBeLessThanOrEqual(2 * codes.length);
  expect(measured.counts.rowsRead).toBeLessThanOrEqual(reads);
});

describe('platform room effects', () => {
  it('derives participant and setup-to-ongoing effects only from successful outcomes', () => {
    expect(
      derivePlatformRoomEffects({
        roomCode: ROOM_CODE,
        actorUserId: 'host-1',
        commandType: 'room.seat.take',
        outcomeKind: 'success',
        previousLifecycle: 'setup',
        lifecycle: 'setup',
        committedRevision: 2,
        nowMs: 1_000,
      }),
    ).toEqual([
      {
        type: 'platform.room.participantJoined',
        roomCode: ROOM_CODE,
        userId: 'host-1',
        joinedAtMs: 1_000,
      },
    ]);
    expect(
      derivePlatformRoomEffects({
        roomCode: ROOM_CODE,
        actorUserId: 'host-1',
        commandType: 'werewolf.game.begin',
        outcomeKind: 'success',
        previousLifecycle: 'setup',
        lifecycle: 'ongoing',
        committedRevision: 9,
        nowMs: 2_000,
      }),
    ).toEqual([
      {
        type: 'platform.room.gameStarted',
        roomCode: ROOM_CODE,
        startedRevision: 9,
        startedAtMs: 2_000,
      },
    ]);
    expect(
      derivePlatformRoomEffects({
        roomCode: ROOM_CODE,
        actorUserId: 'host-1',
        commandType: 'werewolf.game.begin',
        outcomeKind: 'domainRejected',
        previousLifecycle: 'setup',
        lifecycle: 'ongoing',
        committedRevision: 9,
        nowMs: 2_000,
      }),
    ).toEqual([]);
  });

  it('records one game start per room revision under at-least-once delivery', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const measured = createRowCountingDb(env.DB);
    const bindings = { ...env, DB: measured.db };
    const firstEffect = {
      type: 'platform.room.gameStarted' as const,
      roomCode: ROOM_CODE,
      startedRevision: 9,
      startedAtMs: Date.parse('2026-02-01T00:00:00.000Z'),
    };
    await handlePlatformRoomEffect('effect-1', firstEffect, identity(), bindings);
    expect(measured.counts.rowsWritten).toBe(1);

    measured.reset();
    await handlePlatformRoomEffect('effect-1', firstEffect, identity(), bindings);
    await handlePlatformRoomEffect('effect-alias', firstEffect, identity(), bindings);
    expect(measured.counts.rowsWritten).toBe(0);
    expect(info).toHaveBeenCalledTimes(2);
    for (const [line] of info.mock.calls) {
      const entry: unknown = JSON.parse(String(line));
      expect(entry).toMatchObject({
        module: 'platform-room-effects',
        msg: 'room game start already recorded',
        roomId,
        roomCode: ROOM_CODE,
        startedRevision: 9,
      });
      expect(entry).not.toHaveProperty('effectId');
    }

    expect(await readStarts()).toEqual([
      { started_revision: 9, started_at: '2026-02-01T00:00:00.000Z' },
    ]);
  });

  it('keeps every start when deliveries arrive out of revision order', async () => {
    const startedAtMs = Date.parse('2026-02-01T00:00:00.000Z');
    await handlePlatformRoomEffect(
      'effect-later',
      { type: 'platform.room.gameStarted', roomCode: ROOM_CODE, startedRevision: 15, startedAtMs },
      identity(),
      env,
    );
    await handlePlatformRoomEffect(
      'effect-earlier',
      {
        type: 'platform.room.gameStarted',
        roomCode: ROOM_CODE,
        startedRevision: 9,
        startedAtMs: startedAtMs - 1_000,
      },
      identity(),
      env,
    );

    expect(await readStarts()).toEqual([
      { started_revision: 9, started_at: '2026-01-31T23:59:59.000Z' },
      { started_revision: 15, started_at: '2026-02-01T00:00:00.000Z' },
    ]);
  });

  it('rejects a game start for a room that is no longer in the directory', async () => {
    await env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(roomId).run();

    await expect(
      handlePlatformRoomEffect(
        'effect-deleted-room',
        {
          type: 'platform.room.gameStarted',
          roomCode: ROOM_CODE,
          startedRevision: 9,
          startedAtMs: Date.parse('2026-02-01T00:00:00.000Z'),
        },
        identity(),
        env,
      ),
    ).rejects.toThrow(`Room effect directory identity is stale for ${ROOM_CODE}`);
    expect(await readStarts()).toEqual([]);
  });
});
