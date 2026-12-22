/** Interrupted create/delete recovery across D1 and Durable Object storage. */

import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import * as Sentry from '@sentry/cloudflare';
import { env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GameRoomRuntime as GameRoom } from '../GameRoomRuntime';
import { reconcileRooms } from '../maintenance';
import * as directory from '../roomDirectory';
import {
  activateRoomCreation,
  beginRoomDeletion,
  claimRoomCreation,
  findRoomByCreationId,
  markExpiredRoomsDeleting,
  type RoomDirectoryRecord,
  SYSTEM_ROOM_EXPIRY_ACTOR,
} from '../roomDirectory';
import {
  reconcileRoomDirectory,
  recordInterruptedRoomSaga,
  resumeRoomCreation,
  resumeRoomDeletion,
  RoomAuthorityLostError,
} from '../roomSaga';

const NOW_MS = Date.parse('2026-07-10T12:00:00.000Z');
const CONFIG = { templateRoles: ['wolf', 'seer', 'villager', 'villager'] } as const;

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM room_participants').run();
  await env.DB.prepare('DELETE FROM room_game_starts').run();
  await env.DB.prepare('DELETE FROM rooms').run();
});

async function claim(creationId: string): Promise<RoomDirectoryRecord> {
  const result = await claimRoomCreation(
    env,
    {
      gameType: 'werewolf',
      hostUserId: 'host-1',
      creationId,
      configJson: canonicalJson(CONFIG),
    },
    NOW_MS,
  );
  if (result.kind === 'conflict') throw new Error('Unexpected creation conflict');
  return result.room;
}

function getStub(room: RoomDirectoryRecord): DurableObjectStub<GameRoom> {
  return env.GAME_ROOM.get(env.GAME_ROOM.idFromString(room.id));
}

async function activate(claimed: RoomDirectoryRecord) {
  const result = await resumeRoomCreation(env, claimed, NOW_MS);
  if (result === null) throw new Error('Unexpected superseded creation');
  return result;
}

describe('room saga reconciliation', () => {
  it.each(['expiry', 'completed', 'retry'] as const)(
    'does not charge late pending to %s',
    async (scenario) => {
      const { room } = await activate(await claim(`late-${scenario}`));
      const deleting = await beginRoomDeletion(env, room, 'host-1', NOW_MS);
      if (scenario === 'expiry') {
        expect(await markExpiredRoomsDeleting(env, NOW_MS, NOW_MS + 1, 1)).toBe(1);
      } else if (scenario === 'completed') {
        expect(await reconcileRoomDirectory(env, NOW_MS)).toBe(1);
      } else {
        await recordInterruptedRoomSaga(env, deleting, 'delete', new Error('newer'), NOW_MS + 1);
      }
      const before = await findRoomByCreationId(env, room.creationId);
      expect(
        await recordInterruptedRoomSaga(env, deleting, 'delete', new Error('late pending'), NOW_MS),
      ).toBe(scenario === 'completed' ? 'deleted' : 'superseded');
      expect(await findRoomByCreationId(env, room.creationId)).toEqual(before);
    },
  );

  it('retains both causes when a current delete update unexpectedly affects zero rows', async () => {
    const { room } = await activate(await claim('delete-zero-write'));
    const deleting = await beginRoomDeletion(env, room, 'host-1', NOW_MS);
    const pending = new Error('pending');
    await env.DB.prepare(
      'CREATE TRIGGER ignore_update BEFORE UPDATE ON rooms BEGIN SELECT RAISE(IGNORE); END',
    ).run();
    try {
      await expect(
        recordInterruptedRoomSaga(env, deleting, 'delete', pending, NOW_MS),
      ).rejects.toMatchObject({
        errors: [pending, expect.any(Error)],
      });
    } finally {
      await env.DB.prepare('DROP TRIGGER ignore_update').run();
    }
  });

  it('reports a malformed due row without blocking a healthy creation or rewriting the bad row', async () => {
    const bad = await claim('invalid-config');
    const good = await claim('healthy-create');
    // Valid JSON for D1; the canonical encoder rejects infinity and reports its field path.
    const config = '{"not-for-logs":1e999}';
    await env.DB.prepare('UPDATE rooms SET config_json = ? WHERE id = ?')
      .bind(config, bad.id)
      .run();
    const failure = await reconcileRoomDirectory(env, NOW_MS).then(
      () => null,
      (error: unknown) => error,
    );
    expect(await findRoomByCreationId(env, good.creationId)).toMatchObject({ status: 'active' });
    expect(failure).toBeInstanceOf(AggregateError);
    if (!(failure instanceof AggregateError)) throw new Error('Missing reconciliation failure');
    expect(failure.errors).toHaveLength(1);
    const detail: unknown = failure.errors[0];
    if (!(detail instanceof Error)) throw new Error('Missing invalid row error');
    expect(detail.message).toContain(bad.code);
    expect(detail.message).toContain('canonical JSON');
    expect(detail.message).not.toContain('not-for-logs');
    expect(String(detail.cause)).not.toContain('not-for-logs');
    expect(
      await env.DB.prepare(
        'SELECT status, config_json, reconciliation_attempt_count FROM rooms WHERE id = ?',
      )
        .bind(bad.id)
        .first(),
    ).toEqual({ status: 'creating', config_json: config, reconciliation_attempt_count: 0 });
  });

  it('keeps the interruption cause when its failure cannot be recorded', async () => {
    const room = await claim('unrecordable-interruption');
    await env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(room.id).run();
    const cause = new Error('initialization rejected');

    const failure = await recordInterruptedRoomSaga(env, room, 'create', cause, NOW_MS).then(
      () => null,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure).toMatchObject({ errors: [cause, expect.any(Error)] });
  });

  it('retains both deletion and bookkeeping failures in the scheduled alert', async () => {
    const { room } = await activate(await claim('delete-double-failure'));
    await beginRoomDeletion(env, room, 'host-1', NOW_MS);
    await env.DB.prepare(
      `CREATE TRIGGER reject_cleanup BEFORE DELETE ON rooms
      BEGIN SELECT RAISE(ABORT, 'delete failed'); END`,
    ).run();
    try {
      await env.DB.prepare(
        `CREATE TRIGGER reject_bookkeeping BEFORE UPDATE ON rooms
        BEGIN SELECT RAISE(ABORT, 'record failed'); END`,
      ).run();
      await expect(reconcileRoomDirectory(env, NOW_MS)).rejects.toMatchObject({
        errors: [
          expect.objectContaining({
            message: `Room ${room.code} delete saga was interrupted and the failure could not be recorded`,
            errors: [expect.any(Error), expect.any(Error)],
          }),
        ],
      });
    } finally {
      await env.DB.prepare('DROP TRIGGER IF EXISTS reject_bookkeeping').run();
      await env.DB.prepare('DROP TRIGGER reject_cleanup').run();
    }
    await expect(reconcileRoomDirectory(env, NOW_MS)).resolves.toBe(1);
  });

  it('activates a creating row when DO initialization committed before interruption', async () => {
    const room = await claim('interrupted-create');
    const initialized = await getStub(room).initializeRoom({
      roomCode: room.code,
      roomId: room.id,
      gameType: room.gameType,
      hostUserId: room.hostUserId,
      config: CONFIG,
      creationId: room.creationId,
    });
    expect(initialized.success).toBe(true);
    expect((await findRoomByCreationId(env, room.creationId))?.status).toBe('creating');

    await expect(reconcileRoomDirectory(env, NOW_MS)).resolves.toBe(1);
    expect((await findRoomByCreationId(env, room.creationId))?.status).toBe('active');
    await expect(
      getStub(room).getSnapshot({
        roomCode: room.code,
        roomId: room.id,
        creationId: room.creationId,
      }),
    ).resolves.toEqual(initialized.success ? initialized.snapshot : null);
  });

  it('finishes deletion when D1 was marked before DO cleanup', async () => {
    const claimed = await claim('interrupted-delete-before-do');
    const { room } = await activate(claimed);
    const deleting = await beginRoomDeletion(env, room, 'host-1', NOW_MS + 1);

    await expect(reconcileRoomDirectory(env, NOW_MS + 1)).resolves.toBe(1);
    expect(await findRoomByCreationId(env, room.creationId)).toBeNull();
    await expect(
      getStub(deleting).getSnapshot({
        roomCode: deleting.code,
        roomId: deleting.id,
        creationId: deleting.creationId,
      }),
    ).resolves.toBeNull();
  });

  it('expires a create saga that never completed, freeing its code even after DO initialization', async () => {
    const DAY_MS = 24 * 60 * 60 * 1_000;
    const stuck = await claim('stuck-creating');
    const failed = await claim('stuck-failed-create');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await recordInterruptedRoomSaga(env, failed, 'create', new Error('rejected'), NOW_MS);
    }
    expect((await findRoomByCreationId(env, failed.creationId))?.status).toBe('failed');
    const initialized = await claim('stuck-initialized');
    await getStub(initialized).initializeRoom({
      roomCode: initialized.code,
      roomId: initialized.id,
      gameType: initialized.gameType,
      hostUserId: initialized.hostUserId,
      config: CONFIG,
      creationId: initialized.creationId,
    });
    const fresh = await claimRoomCreation(
      env,
      {
        gameType: 'werewolf',
        hostUserId: 'host-1',
        creationId: 'fresh-creating',
        configJson: canonicalJson(CONFIG),
      },
      NOW_MS + DAY_MS,
    );
    if (fresh.kind === 'conflict') throw new Error('Unexpected creation conflict');

    await expect(markExpiredRoomsDeleting(env, NOW_MS, NOW_MS + DAY_MS + 1, 1_000)).resolves.toBe(
      3,
    );
    expect(await findRoomByCreationId(env, fresh.room.creationId)).toMatchObject({
      status: 'creating',
    });
    for (const room of [stuck, failed, initialized]) {
      expect(await findRoomByCreationId(env, room.creationId)).toMatchObject({
        status: 'deleting',
        deleteRequestedBy: SYSTEM_ROOM_EXPIRY_ACTOR,
      });
    }

    // The fresh creating row is resumed and activated in the same pass.
    await expect(reconcileRoomDirectory(env, NOW_MS + DAY_MS + 1)).resolves.toBe(4);
    for (const room of [stuck, failed, initialized]) {
      expect(await findRoomByCreationId(env, room.creationId)).toBeNull();
    }
    await expect(
      getStub(initialized).getSnapshot({
        roomCode: initialized.code,
        roomId: initialized.id,
        creationId: initialized.creationId,
      }),
    ).resolves.toBeNull();
  });

  it('does not count a scheduled creation overtaken before activation', async () => {
    const room = await claim('scheduled-expiry-wins');
    const activateRow = directory.activateRoomCreation;
    const barrier = vi
      .spyOn(directory, 'activateRoomCreation')
      .mockImplementationOnce(async (...args) => {
        expect(await markExpiredRoomsDeleting(env, NOW_MS, NOW_MS + 1, 1)).toBe(1);
        return activateRow(...args);
      });
    await expect(reconcileRooms(env, NOW_MS).finally(() => barrier.mockRestore())).resolves.toEqual(
      { reconciled: 0 },
    );
    expect(await findRoomByCreationId(env, room.creationId)).toMatchObject({
      status: 'deleting',
      deleteRequestedBy: SYSTEM_ROOM_EXPIRY_ACTOR,
    });
  });

  it('does not revive a creation overtaken by expiry before activation or after eviction', async () => {
    const room = await claim('expiry-wins');
    const stub = getStub(room);
    const identity = { roomCode: room.code, roomId: room.id, creationId: room.creationId };
    const command = {
      ...identity,
      gameType: room.gameType,
      hostUserId: room.hostUserId,
      config: CONFIG,
    };
    expect((await stub.initializeRoom(command)).success).toBe(true);
    await markExpiredRoomsDeleting(env, NOW_MS, NOW_MS + 1, 1);
    await expect(activateRoomCreation(env, room, NOW_MS)).resolves.toBeNull();
    await expect(resumeRoomCreation(env, room, NOW_MS)).resolves.toBeNull();
    await reconcileRoomDirectory(env, NOW_MS + 1);
    await evictDurableObject(stub);
    await expect(stub.initializeRoom(command)).resolves.toMatchObject({ success: false });
    await expect(stub.getSnapshot(identity)).resolves.toBeNull();
  });

  it('never rebuilds lost active authority from the original config on create retry', async () => {
    const claimed = await claim('lost-active');
    await resumeRoomCreation(env, claimed, NOW_MS);
    const stub = getStub(claimed);
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      await state.storage.deleteAll();
    });
    await evictDurableObject(stub);
    await expect(resumeRoomCreation(env, claimed, NOW_MS)).rejects.toBeInstanceOf(
      RoomAuthorityLostError,
    );
    const due = vi
      .spyOn(directory, 'listRoomsForReconciliation')
      .mockResolvedValueOnce([{ kind: 'valid', room: claimed }]);
    const record = vi.spyOn(directory, 'recordRoomSagaFailure');
    const capture = vi.spyOn(Sentry, 'captureException');
    try {
      await expect(reconcileRoomDirectory(env, NOW_MS)).rejects.toMatchObject({
        errors: [expect.any(RoomAuthorityLostError)],
      });
      expect(capture).toHaveBeenCalledOnce();
      expect(capture.mock.calls[0]?.[0]).toBeInstanceOf(RoomAuthorityLostError);
      expect(capture.mock.calls[0]?.[1]).toMatchObject({
        tags: { roomStatus: claimed.status, gameType: claimed.gameType },
        extra: { roomCode: claimed.code, creationId: claimed.creationId },
      });
      expect(record).not.toHaveBeenCalled();
    } finally {
      capture.mockRestore();
      due.mockRestore();
      record.mockRestore();
    }
  });

  it('removes the directory row when DO cleanup committed before interruption', async () => {
    const claimed = await claim('interrupted-delete-after-do');
    const { room } = await activate(claimed);
    const deleting = await beginRoomDeletion(env, room, 'host-1', NOW_MS + 1);
    await expect(
      getStub(deleting).deleteRoomStorage({
        roomCode: deleting.code,
        roomId: deleting.id,
        creationId: deleting.creationId,
        shouldDiscardFailedEffects: false,
      }),
    ).resolves.toEqual({ success: true });
    expect((await findRoomByCreationId(env, room.creationId))?.status).toBe('deleting');

    await expect(reconcileRoomDirectory(env, NOW_MS + 1)).resolves.toBe(1);
    expect(await findRoomByCreationId(env, room.creationId)).toBeNull();
  });

  it.each(['delivery', 'expiry'])(
    'keeps host deletion recoverable through %s',
    async (resolution) => {
      const claimed = await claim('delete-waits-outbox');
      const { room } = await activate(claimed);
      const deleting = await beginRoomDeletion(env, room, 'host-1', NOW_MS + 1);
      const stub = getStub(deleting);
      await runInDurableObject(stub, async (_instance: GameRoom, state) => {
        state.storage.sql.exec(`
        INSERT INTO effect_outbox (
          id, origin_command_id, scope, game_type, effect_type, business_key,
          payload_json, status, attempt_count, available_at, created_revision,
          created_at, last_error
        ) VALUES (
          'saga-effect', 'saga-command', 'platform', 'werewolf',
          'room.participant.seated', 'saga-business-key', '{}', 'failed',
          7, 0, 1, 0, 'delivery exhausted'
        )
      `);
      });

      await expect(reconcileRoomDirectory(env, NOW_MS + 1)).rejects.toThrow(
        'room saga reconciliation failures',
      );
      const blocked = await findRoomByCreationId(env, room.creationId);
      expect(blocked).toMatchObject({
        status: 'deleting',
        reconciliationAttemptCount: 1,
      });

      if (resolution === 'delivery') {
        await runInDurableObject(stub, async (_instance: GameRoom, state) => {
          state.storage.sql.exec("DELETE FROM effect_outbox WHERE id = 'saga-effect'");
        });
        await expect(reconcileRoomDirectory(env, NOW_MS + 5 * 60_000 + 1)).resolves.toBe(1);
      } else {
        const expiry = NOW_MS + 24 * 60 * 60 * 1_000;
        await expect(markExpiredRoomsDeleting(env, NOW_MS, expiry, 1)).resolves.toBe(1);
        await expect(markExpiredRoomsDeleting(env, NOW_MS, expiry, 1)).resolves.toBe(0);
        await expect(reconcileRoomDirectory(env, expiry)).resolves.toBe(1);
      }
      expect(await findRoomByCreationId(env, room.creationId)).toBeNull();
    },
  );

  it('discards terminal outbox failures when a stale room expires', async () => {
    const claimed = await claim('expired-delete-failed-outbox');
    const { room } = await activate(claimed);
    const deleting = await beginRoomDeletion(env, room, SYSTEM_ROOM_EXPIRY_ACTOR, NOW_MS + 1);
    const stub = getStub(deleting);
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec(`
        INSERT INTO effect_outbox (
          id, origin_command_id, scope, game_type, effect_type, business_key,
          payload_json, status, attempt_count, available_at, created_revision,
          created_at, last_error
        ) VALUES (
          'expired-failed-effect', 'expired-failed-command', 'platform', 'werewolf',
          'room.participant.seated', 'expired-failed-business-key', '{}', 'failed',
          7, 0, 1, 0, 'delivery exhausted'
        )
      `);
    });

    await expect(reconcileRoomDirectory(env, NOW_MS + 1)).resolves.toBe(1);
    expect(await findRoomByCreationId(env, room.creationId)).toBeNull();
    await expect(
      stub.getSnapshot({
        roomCode: deleting.code,
        roomId: deleting.id,
        creationId: deleting.creationId,
      }),
    ).resolves.toBeNull();
  });

  it('drains committed effects after deletion blocks and the object wakes', async () => {
    await env.DB.prepare("INSERT OR IGNORE INTO users (id) VALUES ('host-1')").run();
    const { room } = await activate(await claim('delete-drain'));
    const stub = getStub(room);
    const identity = { roomId: room.id, roomCode: room.code, creationId: room.creationId };
    await expect(
      stub.authorizeRoomDeletion({ ...identity, actorUserId: 'host-1' }),
    ).resolves.toEqual({
      success: true,
    });
    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      const result = await instance.dispatchUserCommand({
        ...identity,
        actorUserId: 'host-1',
        commandId: 'before-delete',
        controlledSeat: null,
        command: { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } },
      });
      expect(result).toMatchObject({ kind: 'decided', result: { kind: 'committed' } });
      state.storage.sql.exec('UPDATE effect_outbox SET available_at = ?', Date.now() + 600_000);
      await state.storage.deleteAlarm();
    });
    await beginRoomDeletion(env, room, 'host-1', NOW_MS);
    await expect(
      stub.deleteRoomStorage({ ...identity, shouldDiscardFailedEffects: false }),
    ).resolves.toMatchObject({ success: false, reason: 'room_effects_pending' });
    await evictDurableObject(stub);
    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      expect(await state.storage.getAlarm()).not.toBeNull();
      state.storage.sql.exec('UPDATE effect_outbox SET available_at = 0');
      await instance.alarm();
      expect(state.storage.sql.exec('SELECT id FROM effect_outbox').toArray()).toEqual([]);
    });
    expect(
      await env.DB.prepare('SELECT user_id FROM room_participants WHERE room_id = ?')
        .bind(room.id)
        .first(),
    ).toEqual({ user_id: 'host-1' });
    await expect(reconcileRoomDirectory(env, NOW_MS)).resolves.toBe(1);
    expect(await findRoomByCreationId(env, room.creationId)).toBeNull();
  });

  it.each(['pending', 'retry', 'expiry', 'deleted'] as const)(
    'counts only completed scheduled deletions: %s',
    async (race) => {
      const claimed = await claim('expired-delete-pending-outbox');
      const { room } = await activate(claimed);
      const deleting = await beginRoomDeletion(
        env,
        room,
        race === 'pending' ? SYSTEM_ROOM_EXPIRY_ACTOR : 'host-1',
        NOW_MS + 1,
      );
      const stub = getStub(deleting);
      await runInDurableObject(stub, async (_instance: GameRoom, state) => {
        state.storage.sql.exec(
          `
        INSERT INTO effect_outbox (
          id, origin_command_id, scope, game_type, effect_type, business_key,
          payload_json, status, attempt_count, available_at, created_revision,
          created_at, last_error
        ) VALUES (
          'expired-pending-effect', 'expired-pending-command', 'platform', 'werewolf',
          'room.participant.seated', 'expired-pending-business-key', '{}', 'pending',
          1, ?, 1, 0, NULL
        )
      `,
          Date.now() + 60_000,
        );
      });

      const record = directory.recordRoomSagaFailure;
      let newer: RoomDirectoryRecord | null = null;
      const barrier = vi
        .spyOn(directory, 'recordRoomSagaFailure')
        .mockImplementationOnce(async (bindings, row, ...args) => {
          if (race === 'retry') {
            expect((await resumeRoomDeletion(bindings, row, NOW_MS + 2)).kind).toBe('pending');
          } else if (race === 'expiry') {
            expect(await markExpiredRoomsDeleting(bindings, NOW_MS, NOW_MS + 2, 1)).toBe(1);
          } else if (race === 'deleted') {
            await runInDurableObject(stub, (_instance: GameRoom, state) => {
              state.storage.sql.exec("DELETE FROM effect_outbox WHERE id='expired-pending-effect'");
            });
            expect((await resumeRoomDeletion(bindings, row, NOW_MS + 2)).kind).toBe('deleted');
          }
          newer = await findRoomByCreationId(bindings, room.creationId);
          return record(bindings, row, ...args);
        });
      const pass = reconcileRooms(env, NOW_MS + 1).finally(() => barrier.mockRestore());
      if (race !== 'pending') {
        await expect(pass).resolves.toEqual({ reconciled: race === 'deleted' ? 1 : 0 });
        const after = await findRoomByCreationId(env, room.creationId);
        expect(after).toEqual(newer);
        if (race === 'deleted') expect(after).toBeNull();
        else
          expect(after).toMatchObject({
            status: 'deleting',
            deleteRequestedBy: race === 'retry' ? 'host-1' : SYSTEM_ROOM_EXPIRY_ACTOR,
            reconciliationAttemptCount: race === 'retry' ? 1 : 0,
          });
        return;
      }
      await expect(pass).rejects.toThrow('room saga reconciliation failures');
      expect(await findRoomByCreationId(env, room.creationId)).toMatchObject({
        status: 'deleting',
        reconciliationAttemptCount: 1,
        reconcileAfter: new Date(NOW_MS + 1 + 5 * 60_000).toISOString(),
        lastError: `Room ${room.code} deletion blocked: room_effects_pending`,
      });
    },
  );

  it('fails fast when persisted config is valid JSON but not canonical JSON', async () => {
    const roomId = env.GAME_ROOM.newUniqueId().toString();
    await env.DB.prepare(
      `INSERT INTO rooms (
        id, code, game_type, host_user_id, creation_id, config_json, status,
        created_at, updated_at
      ) VALUES (?, '7654', 'werewolf', 'host-1', 'noncanonical-config',
        '{"templateRoles": ["wolf","seer","villager","villager"]}', 'active',
        '2026-07-10T12:00:00.000Z', '2026-07-10T12:00:00.000Z')`,
    )
      .bind(roomId)
      .run();

    await expect(findRoomByCreationId(env, 'noncanonical-config')).rejects.toThrow(
      'rooms.config_json must use canonical JSON encoding',
    );
  });
});
