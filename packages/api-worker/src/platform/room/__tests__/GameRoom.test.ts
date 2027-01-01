/** Generic room Durable Object integration and idempotency contracts. */

import { DEFAULT_SPOTMATCH_CONFIG } from '@game-judge/game-engine/games/spotmatch/public';
import {
  WEREWOLF_STATE_CODEC,
  type WerewolfPublicCommand,
} from '@game-judge/game-engine/games/werewolf/public';
import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';
import {
  REASON_COMMAND_ID_CONFLICT,
  REASON_NO_STATE,
  REASON_NOT_HOST,
  REASON_SEAT_EMPTY,
} from '@game-judge/game-engine/platform/protocol/reasons';
import { REALTIME_CLOSE_CODE } from '@game-judge/game-engine/platform/realtime/closeCodes';
import {
  createCommandFrame,
  createSyncFrame,
  parseServerFrame,
} from '@game-judge/game-engine/platform/realtime/protocol';
import * as Sentry from '@sentry/cloudflare';
import {
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
  SELF,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import * as alarm from '../../commands/roomAlarm';
import { initializeRoomStorage } from '../../commands/storageSchema';
import { STALE_SOCKET_SWEEP_INTERVAL_MS } from '../../realtime/RoomGateway';
import * as realtimeTraffic from '../../telemetry/realtimeTraffic';
import { enqueueUserEvent } from '../../userInbox/inbox';
import type { GameRoomRuntime as GameRoom } from '../GameRoomRuntime';
import type { DispatchRoomResult, InitializeRoomResult } from '../types';

const ROOM_CODE = '1234';
const TEMPLATE_ROLES = ['wolf', 'seer', 'villager', 'villager'] as const;

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM user_event_inbox').run();
  await env.DB.prepare('DELETE FROM room_participants').run();
  await env.DB.prepare('DELETE FROM room_game_starts').run();
  await env.DB.prepare('DELETE FROM rooms').run();
  await env.DB.prepare("DELETE FROM users WHERE id IN ('host-1', 'player-1')").run();
  await env.DB.prepare("INSERT INTO users (id) VALUES ('host-1'), ('player-1')").run();
});

afterEach(deleteCurrentRoomAlarms);

function getStub(): DurableObjectStub<GameRoom> {
  return env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
}

function roomIdentity(stub: DurableObjectStub<GameRoom>, creationId = 'creation-1') {
  return { roomCode: ROOM_CODE, roomId: stub.id.toString(), creationId };
}

async function initialize(
  stub: DurableObjectStub<GameRoom>,
  creationId = 'creation-1',
): Promise<InitializeRoomResult> {
  return initializeTestRoom(stub, {
    ...roomIdentity(stub, creationId),
    gameType: 'werewolf',
    hostUserId: 'host-1',
    config: { templateRoles: TEMPLATE_ROLES },
  });
}

async function dispatch(
  stub: DurableObjectStub<GameRoom>,
  input: {
    readonly commandId: string;
    readonly actorUserId: string;
    readonly command: WerewolfPublicCommand;
    readonly controlledSeat?: number | null;
  },
): Promise<DispatchRoomResult> {
  return stub.dispatchUserCommand({
    ...roomIdentity(stub),
    commandId: input.commandId,
    actorUserId: input.actorUserId,
    controlledSeat: input.controlledSeat ?? null,
    command: input.command,
  });
}

function requireCommitted(result: DispatchRoomResult) {
  if (result.kind !== 'decided') {
    throw new Error(`Expected decided command, received ${result.reason}`);
  }
  if (result.result.kind !== 'committed') {
    throw new Error(`Expected committed command, received ${result.result.reason}`);
  }
  return {
    ...result,
    result: {
      ...result.result,
      snapshot: {
        ...result.result.snapshot,
        state: WEREWOLF_STATE_CODEC.parse(result.result.snapshot.state),
      },
    },
  };
}

describe('GameRoom initialization', () => {
  it('fails fast before initialization instead of hanging', async () => {
    const stub = getStub();

    await expect(stub.getSnapshot(roomIdentity(stub))).resolves.toBeNull();
    await expect(
      dispatch(stub, {
        commandId: 'before-init',
        actorUserId: 'host-1',
        command: { type: 'werewolf.roles.assign', gameSequence: 0 },
      }),
    ).resolves.toEqual({ kind: 'unavailable', reason: REASON_NO_STATE });
  });

  it('creates state from config and replays only the exact creation command', async () => {
    const stub = getStub();
    const first = await initialize(stub);
    const replay = await initialize(stub);

    expect(first).toMatchObject({ success: true, isReplay: false });
    expect(replay).toMatchObject({ success: true, isReplay: true });
    await runInDurableObject(stub, async (instance: GameRoom) => {
      await expect(
        instance.initializeRoom({
          ...roomIdentity(stub, 'creation-2'),
          gameType: 'werewolf',
          hostUserId: 'host-1',
          config: { templateRoles: TEMPLATE_ROLES },
        }),
      ).rejects.toThrow('Room identity does not match Durable Object storage');
    });
    if (!first.success) throw new Error(first.reason);
    const state = WEREWOLF_STATE_CODEC.parse(first.snapshot.state);
    expect(state).toMatchObject({
      gameType: 'werewolf',
      roomCode: ROOM_CODE,
      hostUserId: 'host-1',
      status: GameStatus.Unseated,
      templateRoles: TEMPLATE_ROLES,
      rules: { isSheriffElectionEnabled: true },
    });
  });

  it('validates the current schema idempotently without losing room state', async () => {
    const stub = getStub();
    expect(await initialize(stub)).toMatchObject({ success: true });

    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      await expect(initializeRoomStorage(state.storage)).resolves.toBe('current');
      await expect(initializeRoomStorage(state.storage)).resolves.toBe('current');
      expect(state.storage.sql.exec('SELECT revision FROM room_state').one()).toEqual({
        revision: 1,
      });
    });
  });

  it('logs room identity and rethrows when persisted game state cannot be parsed', async () => {
    const stub = getStub();
    await initialize(stub);
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await runInDurableObject(stub, async (instance: GameRoom, state) => {
        state.storage.sql.exec("UPDATE room_state SET game_state = '{}' WHERE id = 1");
        await expect(instance.getSnapshot(roomIdentity(stub))).rejects.toThrow();
      });
      expect(report).toHaveBeenCalledOnce();
      const message: unknown = report.mock.calls[0]?.[0];
      if (typeof message !== 'string') throw new Error('Missing structured state failure log');
      const logged: unknown = JSON.parse(message);
      expect(logged).toMatchObject({
        module: 'RoomStateStore',
        msg: 'persisted game state is invalid',
        roomCode: ROOM_CODE,
        creationId: 'creation-1',
        gameType: 'werewolf',
        revision: 1,
      });
      if (
        logged === null ||
        typeof logged !== 'object' ||
        !('errorMessage' in logged) ||
        typeof logged.errorMessage !== 'string'
      )
        throw new Error('Missing state decoding error message');
      expect(logged.errorMessage).not.toBe('');
    } finally {
      report.mockRestore();
    }
  });

  it('discards storage with an unexpected table', async () => {
    const stub = getStub();
    await initialize(stub);
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec(`
        CREATE TABLE unexpected_table (id INTEGER PRIMARY KEY) STRICT;
        INSERT INTO unexpected_table (id) VALUES (1);
      `);
      await expect(initializeRoomStorage(state.storage)).resolves.toBe('discarded');
      expect(state.storage.sql.exec('SELECT COUNT(*) AS count FROM room_state').one()).toEqual({
        count: 0,
      });
      expect(
        state.storage.sql
          .exec("SELECT name FROM sqlite_master WHERE name = 'unexpected_table'")
          .toArray(),
      ).toEqual([]);
      await expect(initializeRoomStorage(state.storage)).resolves.toBe('current');
    });
  });

  it.each([false, true])(
    'requires admin authorization and records an idempotent settlement replay (retired: %s)',
    async (retired) => {
      const stub = getStub();
      await initialize(stub);
      const effectId = `failed-settlement-${stub.id}`;
      await env.DB.prepare("UPDATE users SET is_anonymous = 0 WHERE id = 'host-1'").run();
      await runInDurableObject(stub, async (_instance: GameRoom, state) => {
        state.storage.sql.exec(
          `INSERT INTO effect_outbox (
        id, origin_command_id, scope, game_type, effect_type, business_key, payload_json,
        status, attempt_count, available_at, created_revision, created_at, last_error
      ) VALUES (?, 'ended', 'game', 'werewolf', 'werewolf.game.ended', 'settlement', ?, 'failed', 7, 0, 1, 0, 'dependency unavailable')`,
          effectId,
          JSON.stringify({
            type: 'werewolf.game.ended',
            payload: {
              roomCode: ROOM_CODE,
              participants: [
                { userId: 'host-1', role: 'wolf' },
                ...Array.from({ length: 5 }, (_, index) => ({
                  userId: `guest-${index}`,
                  role: 'villager',
                })),
              ],
            },
          }),
        );
        if (retired) {
          state.storage.kv.delete('room.format');
          state.storage.sql.exec("UPDATE room_state SET game_state = '{}'");
        }
      });
      if (retired) {
        await evictDurableObject(stub);
        await expect(
          stub.deleteRoomStorage({ ...roomIdentity(stub), shouldDiscardFailedEffects: true }),
        ).resolves.toMatchObject({ success: false });
      }
      const command = {
        ...roomIdentity(stub),
        id: crypto.randomUUID(),
        effectId,
        reason: 'dependency repaired',
      };
      const request = (token?: string) =>
        SELF.fetch('https://test.local/admin/effect-replays', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token === undefined ? {} : { 'X-Admin-Token': token }),
          },
          body: JSON.stringify(command),
        });
      expect((await request()).status).toBe(401);
      expect((await request('invalid')).status).toBe(403);
      const token = 'test-admin-token-do-not-use-in-production';
      expect((await request(token)).status).toBe(202);
      // The replay wakes the room now: run that alarm unless workerd already started it, then wait
      // for delivery. A second manual alarm() would find the effect claimed and return early.
      await runDurableObjectAlarm(stub);
      await vi.waitFor(async () => {
        await runInDurableObject(stub, async (instance: GameRoom) => {
          expect(await instance.readEffectReplay(command)).toMatchObject({
            id: command.id,
            effect_id: effectId,
            reason: command.reason,
            requested_by: 'admin-token',
            status: 'succeeded',
          });
        });
      });
      await runInDurableObject(stub, async (_instance: GameRoom, state) => {
        expect(state.storage.sql.exec('SELECT COUNT(*) AS count FROM effect_outbox').one()).toEqual(
          {
            count: 0,
          },
        );
        await state.storage.deleteAlarm();
        if (retired) {
          expect(state.storage.sql.exec('SELECT revision FROM room_state').one()).toEqual({
            revision: 1,
          });
          expect(state.storage.sql.exec('SELECT * FROM command_receipts').toArray()).toEqual([]);
        }
      });
      expect(
        await env.DB.prepare('SELECT event_id FROM user_event_inbox WHERE event_id = ?')
          .bind(`${effectId}:host-1`)
          .first(),
      ).not.toBeNull();
      expect((await request(token)).status).toBe(202);
      const response = await SELF.fetch('https://test.local/admin/effect-replays/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
        body: JSON.stringify({ ...roomIdentity(stub), id: command.id }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        replay: { id: command.id, status: 'succeeded' },
      });
    },
  );

  it('discards storage with missing columns and recreates the current schema', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec('DROP TABLE room_state');
      state.storage.sql.exec(`
        CREATE TABLE room_state (
          id INTEGER PRIMARY KEY,
          game_state TEXT NOT NULL,
          revision INTEGER NOT NULL
        )
      `);
      state.storage.sql.exec(
        "INSERT INTO room_state (id, game_state, revision) VALUES (1, '{}', 3)",
      );

      await expect(initializeRoomStorage(state.storage)).resolves.toBe('discarded');
      expect(
        state.storage.sql
          .exec<{ name: string }>('PRAGMA table_info(room_state)')
          .toArray()
          .map((column) => column.name),
      ).toContain('initialization_json');
      expect(state.storage.sql.exec('SELECT COUNT(*) AS count FROM room_state').one()).toEqual({
        count: 0,
      });
    });
  });

  it('discards storage with an unexpected column and clears its alarm', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec('ALTER TABLE command_receipts ADD COLUMN unexpected TEXT');
      await state.storage.setAlarm(Date.now() + 60_000);
      await expect(initializeRoomStorage(state.storage)).resolves.toBe('discarded');
      expect(await state.storage.getAlarm()).toBeNull();
      expect(state.storage.sql.exec('SELECT COUNT(*) AS count FROM room_state').one()).toEqual({
        count: 0,
      });
      expect(
        state.storage.sql
          .exec<{ name: string }>('PRAGMA table_info(command_receipts)')
          .toArray()
          .map((column) => column.name),
      ).not.toContain('unexpected');
    });
  });
});

describe('GameRoom command receipts', () => {
  it('correlates committed, replayed and conflicting decisions without command data', async ({
    onTestFinished,
  }) => {
    const stub = getStub();
    await initialize(stub);
    const info = vi.spyOn(console, 'info');
    onTestFinished(() => info.mockRestore());
    const commandId = crypto.randomUUID();
    const take = (seat: number) =>
      dispatch(stub, {
        commandId,
        actorUserId: 'host-1',
        command: { type: 'room.seat.take', seat, profile: { displayName: 'private-name' } },
      });
    await take(0);
    await take(0);
    await take(1);
    const lines = info.mock.calls
      .map(([line]) => String(line))
      .filter((line) => line.includes(commandId));
    const context = {
      roomId: stub.id.toString(),
      roomCode: ROOM_CODE,
      gameType: 'werewolf',
      revision: 2,
    };
    expect(lines.map((line): unknown => JSON.parse(line))).toEqual([
      expect.objectContaining({
        ...context,
        decision: 'committed',
        isReplay: false,
        userId: 'host-1',
      }),
      expect.objectContaining({ ...context, msg: 'room state delivery', delivered: 0 }),
      expect.objectContaining({
        ...context,
        decision: 'committed',
        isReplay: true,
        userId: 'host-1',
      }),
      expect.objectContaining({
        ...context,
        decision: 'rejected',
        outcome: 'conflict',
        commandKind: 'seat.take',
        rejectionCode: 'command_id_conflict',
        userId: 'host-1',
      }),
    ]);
    // The sender is named for the admin diagnosis; the command's content never is.
    expect(lines.join('')).not.toMatch(/private-name|"seat"|creation-1|commandType/i);
  });

  it('classifies a rejected deal and its replay without copying arbitrary command names or payloads', async ({
    onTestFinished,
  }) => {
    const stub = getStub();
    await initialize(stub);
    const info = vi.spyOn(console, 'info');
    onTestFinished(() => info.mockRestore());
    const deal = {
      ...roomIdentity(stub),
      controlledSeat: null,
      commandId: crypto.randomUUID(),
      actorUserId: 'host-1',
      command: { type: 'werewolf.roles.assign', extra: 'private-input' },
    };
    await stub.dispatchUserCommand(deal);
    await stub.dispatchUserCommand(deal);
    await stub.dispatchUserCommand({
      ...deal,
      commandId: crypto.randomUUID(),
      command: { type: 'werewolf.private-input' },
    });
    const lines = info.mock.calls
      .map(([line]) => String(line))
      .filter((line) => line.includes('room command decided'));
    expect(lines.join('')).not.toContain('private-input');
    expect(lines.map((line): unknown => JSON.parse(line))).toMatchObject([
      { commandKind: 'roles.assign', rejectionCode: 'VALIDATION_ERROR', isReplay: false },
      { commandKind: 'roles.assign', rejectionCode: 'VALIDATION_ERROR', isReplay: true },
      { commandKind: 'other', rejectionCode: 'VALIDATION_ERROR' },
    ]);
  });

  it('serializes two seat moves started in one event before either transaction runs', async () => {
    const stub = getStub();
    await initialize(stub);
    const identity = roomIdentity(stub);
    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      const sql = state.storage.sql;
      const take = (commandId: string, seat: number) =>
        instance.dispatchUserCommand({
          ...identity,
          actorUserId: 'host-1',
          controlledSeat: null,
          commandId,
          command: { type: 'room.seat.take', seat, profile: { displayName: 'Player' } },
        });
      const results = await Promise.allSettled([take('first', 0), take('second', 1)]);
      expect(results).toMatchObject(
        [2, 3].map((revision) => ({
          status: 'fulfilled',
          value: {
            kind: 'decided',
            isReplay: false,
            result: {
              kind: 'committed',
              outcome: { kind: 'success' },
              snapshot: { revision },
            },
          },
        })),
      );
      const snapshot = await instance.getSnapshot(identity);
      expect(snapshot?.revision).toBe(3);
      const roster = WEREWOLF_STATE_CODEC.parse(snapshot?.state).roster;
      expect(Object.keys(roster)).toEqual(['1']);
      expect(roster[1]).toMatchObject({ userId: 'host-1' });
      expect(
        sql
          .exec(
            'SELECT command_id, decision_kind, revision FROM command_receipts ORDER BY revision',
          )
          .toArray(),
      ).toEqual([
        { command_id: 'first', decision_kind: 'committed', revision: 2 },
        { command_id: 'second', decision_kind: 'committed', revision: 3 },
      ]);
      expect(
        sql
          .exec('SELECT origin_command_id, effect_type, created_revision FROM effect_outbox')
          .toArray(),
      ).toEqual([
        {
          origin_command_id: 'first',
          effect_type: 'platform.room.participantJoined',
          created_revision: 2,
        },
      ]);
      expect(await state.storage.getAlarm()).not.toBeNull();
    });
  });

  it.each([
    ['seat contention', 'player-1', 0, 'second', 2, 2],
    ['seat move', 'host-1', 1, 'second', 3, 2],
    ['identical retry', 'host-1', 0, 'first', 2, 1],
    ['id conflict', 'host-1', 1, 'first', 2, 1],
  ] as const)(
    'serializes concurrent %s',
    async (scenario, actorUserId, seat, commandId, revision, receipts) => {
      const stub = getStub();
      await initialize(stub);
      const take = (id: string, actor: string, target: number) =>
        dispatch(stub, {
          commandId: id,
          actorUserId: actor,
          command: { type: 'room.seat.take', seat: target, profile: { displayName: 'Player' } },
        });
      // Park delivery so both commands reach the real outbox before the first join drains.
      const wake = vi.spyOn(alarm, 'requestWakeNoLaterThan').mockResolvedValue(undefined);
      const results = await Promise.all([
        take('first', 'host-1', 0),
        take(commandId, actorUserId, seat),
      ]).finally(() => wake.mockRestore());
      const snapshot = await stub.getSnapshot(roomIdentity(stub));
      expect(snapshot?.revision).toBe(revision);
      const roster = WEREWOLF_STATE_CODEC.parse(snapshot?.state).roster;
      expect(Object.values(roster)).toHaveLength(1);
      const decisions = results.map((result) => {
        if (result.kind !== 'decided') throw new Error(result.reason);
        return result;
      });
      expect(decisions.filter((d) => d.result.kind === 'committed' && !d.isReplay)).toHaveLength(
        revision - 1,
      );
      if (scenario === 'identical retry') {
        expect(decisions[0].result).toEqual(decisions[1].result);
        expect(decisions.some((d) => d.isReplay)).toBe(true);
      }
      if (scenario === 'id conflict') {
        expect(decisions.map((d) => d.result)).toContainEqual({
          kind: 'rejected',
          commandId,
          reason: REASON_COMMAND_ID_CONFLICT,
        });
      }
      await runInDurableObject(stub, (_instance, state) => {
        expect(
          state.storage.sql
            .exec("SELECT revision FROM command_receipts WHERE command_id IN ('first', 'second')")
            .toArray(),
        ).toHaveLength(receipts);
        expect(
          state.storage.sql
            .exec(
              "SELECT created_revision FROM effect_outbox WHERE effect_type = 'platform.room.participantJoined'",
            )
            .one(),
        ).toEqual({ created_revision: 2 });
      });
    },
  );

  it('retains expired receipts through retries until the last outbox reference is gone', async () => {
    const stub = getStub();
    await initialize(stub);
    const request = {
      commandId: 'held',
      actorUserId: 'host-1',
      command: { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } },
    } as const;
    const wake = vi.spyOn(alarm, 'requestWakeNoLaterThan').mockResolvedValue(undefined);
    try {
      requireCommitted(await dispatch(stub, request));
      await runInDurableObject(stub, (_instance, state) => {
        state.storage.sql.exec(
          "UPDATE command_receipts SET created_at=0, expires_at=1 WHERE command_id='held'",
        );
      });
      expect(requireCommitted(await dispatch(stub, request)).isReplay).toBe(true);
      await runInDurableObject(stub, (_instance, state) => {
        state.storage.sql
          .exec("DELETE FROM effect_outbox WHERE origin_command_id='held' RETURNING id")
          .one();
      });
      requireCommitted(
        await dispatch(stub, {
          ...request,
          commandId: 'move',
          command: { ...request.command, seat: 1 },
        }),
      );
      await runInDurableObject(stub, (_instance, state) => {
        expect(state.storage.sql.exec('SELECT command_id FROM command_receipts').toArray()).toEqual(
          [{ command_id: 'move' }],
        );
      });
    } finally {
      wake.mockRestore();
    }
  });

  it('replays reordered commands and persisted receipts without changing state', async () => {
    const stub = getStub();
    await initialize(stub);
    const request = {
      commandId: 'reordered-seat',
      actorUserId: 'host-1',
      command: {
        type: 'room.seat.take',
        seat: 0,
        profile: { displayName: 'Host', avatarUrl: 'https://example.com/avatar.png' },
      },
    } as const;
    const first = requireCommitted(await dispatch(stub, request));
    const replay = requireCommitted(
      await dispatch(stub, {
        ...request,
        command: {
          profile: { avatarUrl: 'https://example.com/avatar.png', displayName: 'Host' },
          seat: 0,
          type: 'room.seat.take',
        },
      }),
    );
    expect(replay.isReplay).toBe(true);
    expect(replay.result).toEqual(first.result);

    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec(
        'UPDATE command_receipts SET request_json = ? WHERE command_id = ?',
        JSON.stringify({
          command: request.command,
          controlledSeat: null,
          actor: { userId: request.actorUserId, kind: 'user' },
        }),
        request.commandId,
      );
    });
    expect(requireCommitted(await dispatch(stub, request))).toEqual(replay);
    expect((await stub.getSnapshot(roomIdentity(stub)))?.revision).toBe(2);
  });

  it('uses the authenticated actor identity and replays an identical command once', async () => {
    const stub = getStub();
    await initialize(stub);
    const request = {
      commandId: 'seat-host',
      actorUserId: 'host-1',
      command: {
        type: 'room.seat.take',
        seat: 0,
        profile: { displayName: '房主' },
      },
    } as const;

    const first = requireCommitted(await dispatch(stub, request));
    const replay = requireCommitted(await dispatch(stub, request));

    expect(first.isReplay).toBe(false);
    expect(first.result.snapshot.revision).toBe(2);
    expect(first.result.snapshot.state.roster[0]).toMatchObject({ userId: 'host-1' });
    expect(replay.isReplay).toBe(true);
    expect(replay.result).toEqual(first.result);
    expect((await stub.getSnapshot(roomIdentity(stub)))?.revision).toBe(2);

    const left = requireCommitted(
      await dispatch(stub, {
        commandId: 'leave-host',
        actorUserId: request.actorUserId,
        command: { type: 'room.seat.leave' },
      }),
    );
    expect(left.result.snapshot.revision).toBe(3);
    const late = requireCommitted(await dispatch(stub, request));
    expect(late.isReplay).toBe(true);
    expect(late.result.commandId).toBe(request.commandId);
    expect(late.result.snapshot).toEqual(left.result.snapshot);
    expect(late.result.snapshot.state.roster).not.toHaveProperty('0');
    expect((await stub.getSnapshot(roomIdentity(stub)))?.revision).toBe(3);
    await runInDurableObject(stub, (_instance, state) => {
      expect(
        state.storage.sql
          .exec("SELECT revision FROM command_receipts WHERE command_id = 'seat-host'")
          .one(),
      ).toEqual({ revision: 2 });
    });
  });

  it('advances revision for a committed state event even when JSON values are unchanged', async () => {
    const stub = getStub();
    await initialize(stub);
    await dispatch(stub, {
      commandId: 'seat-for-noop-profile',
      actorUserId: 'host-1',
      command: {
        type: 'room.seat.take',
        seat: 0,
        profile: { displayName: '房主' },
      },
    });

    const update = requireCommitted(
      await dispatch(stub, {
        commandId: 'same-profile-value',
        actorUserId: 'host-1',
        command: {
          type: 'room.profile.update',
          profile: { displayName: '房主' },
        },
      }),
    );

    expect(update.result.snapshot.revision).toBe(3);
    expect((await stub.getSnapshot(roomIdentity(stub)))?.revision).toBe(3);
  });

  it('rejects command ID reuse by another actor or request body', async () => {
    const stub = getStub();
    await initialize(stub);
    await dispatch(stub, {
      commandId: 'bound-command',
      actorUserId: 'host-1',
      command: {
        type: 'room.seat.take',
        seat: 0,
        profile: { displayName: '房主' },
      },
    });

    const actorConflict = await dispatch(stub, {
      commandId: 'bound-command',
      actorUserId: 'player-1',
      command: {
        type: 'room.seat.take',
        seat: 0,
        profile: { displayName: '玩家' },
      },
    });
    const bodyConflict = await dispatch(stub, {
      commandId: 'bound-command',
      actorUserId: 'host-1',
      command: { type: 'room.seat.leave' },
    });

    if (actorConflict.kind !== 'decided') throw new Error(actorConflict.reason);
    if (bodyConflict.kind !== 'decided') throw new Error(bodyConflict.reason);
    expect(actorConflict.result).toEqual({
      kind: 'rejected',
      commandId: 'bound-command',
      reason: REASON_COMMAND_ID_CONFLICT,
    });
    expect(bodyConflict.result).toEqual(actorConflict.result);
  });

  it('persists an engine rejection so changed state cannot turn its retry into an action', async () => {
    const stub = getStub();
    await initialize(stub);
    await dispatch(stub, {
      commandId: 'host-seat',
      actorUserId: 'host-1',
      command: {
        type: 'room.seat.take',
        seat: 0,
        profile: { displayName: '房主' },
      },
    });
    const lobby = await stub.getSnapshot(roomIdentity(stub));
    if (lobby === null) throw new Error('Expected initialized snapshot');
    const rejectedRequest = {
      commandId: 'view-empty-bot',
      actorUserId: 'host-1',
      controlledSeat: 2,
      command: {
        type: 'werewolf.role.viewed',
        gameSequence: WEREWOLF_STATE_CODEC.parse(lobby.state).gameSequence,
      },
    } as const;

    const first = await dispatch(stub, rejectedRequest);
    if (first.kind !== 'decided') throw new Error(first.reason);
    expect(first.result).toEqual({
      kind: 'rejected',
      commandId: 'view-empty-bot',
      reason: REASON_SEAT_EMPTY,
    });
    await dispatch(stub, {
      commandId: 'fill-bots',
      actorUserId: 'host-1',
      command: { type: 'room.seat.fillBots' },
    });
    await dispatch(stub, {
      commandId: 'assign-roles',
      actorUserId: 'host-1',
      command: {
        type: 'werewolf.roles.assign',
        gameSequence: rejectedRequest.command.gameSequence,
      },
    });

    const replay = await dispatch(stub, rejectedRequest);
    expect(replay).toEqual({ kind: 'decided', result: first.result, isReplay: true });
    const snapshot = await stub.getSnapshot(roomIdentity(stub));
    if (snapshot === null) throw new Error('Expected initialized snapshot');
    expect(WEREWOLF_STATE_CODEC.parse(snapshot.state).roleViewedSeats).not.toContain(2);
  });

  it('writes the authoritative state and receipt before delivering its platform effect', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      const request = {
        ...roomIdentity(stub),
        commandId: 'seat-with-effect',
        actorUserId: 'host-1',
        controlledSeat: null,
        command: {
          type: 'room.seat.take',
          seat: 0,
          profile: { displayName: '房主' },
        },
      } as const;
      const first = requireCommitted(await instance.dispatchUserCommand(request));
      // A refreshed client resends the saved command without knowing the first decision.
      const replay = requireCommitted(await instance.dispatchUserCommand(request));
      expect(replay.isReplay).toBe(true);
      expect(replay.result).toEqual(first.result);
      const room = state.storage.sql
        .exec('SELECT game_type, revision FROM room_state WHERE id = 1')
        .one();
      const receipt = state.storage.sql
        .exec(
          `SELECT actor_id, command_type, decision_kind, revision
          FROM command_receipts WHERE command_id = 'seat-with-effect'`,
        )
        .one();
      expect(room).toEqual({
        game_type: 'werewolf',
        revision: 2,
      });
      expect(receipt).toEqual({
        actor_id: 'host-1',
        command_type: 'room.seat.take',
        decision_kind: 'committed',
        revision: 2,
      });
      expect(
        state.storage.sql
          .exec(
            `SELECT status, effect_type, business_key
            FROM effect_outbox WHERE origin_command_id = 'seat-with-effect'`,
          )
          .one(),
      ).toEqual({
        status: 'pending',
        effect_type: 'platform.room.participantJoined',
        business_key: 'user:host-1',
      });
      await state.storage.deleteAlarm();
    });

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      await instance.alarm();
      expect(state.storage.sql.exec('SELECT COUNT(*) AS count FROM effect_outbox').one()).toEqual({
        count: 0,
      });
    });
    const participant = await env.DB.prepare(
      'SELECT user_id FROM room_participants WHERE room_id = ?',
    )
      .bind(stub.id.toString())
      .first();
    expect(participant).toEqual({ user_id: 'host-1' });
  });

  it('fails fast on invalid persisted state and still authorizes room deletion', async () => {
    const stub = getStub();
    await initialize(stub);
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec(
        `UPDATE room_state SET game_state = json_remove(game_state, '$.status') WHERE id = 1`,
      );
    });

    await runInDurableObject(stub, async (instance: GameRoom) => {
      await expect(instance.getSnapshot(roomIdentity(stub))).rejects.toThrow('GameState.status');
      await expect(
        instance.authorizeRoomDeletion({
          ...roomIdentity(stub, 'wrong-creation'),
          actorUserId: 'host-1',
        }),
      ).rejects.toThrow('Room identity does not match Durable Object storage');
    });
    await expect(
      stub.authorizeRoomDeletion({ ...roomIdentity(stub), actorUserId: 'player-1' }),
    ).resolves.toEqual({ success: false, reason: REASON_NOT_HOST });
    await expect(
      stub.authorizeRoomDeletion({ ...roomIdentity(stub), actorUserId: 'host-1' }),
    ).resolves.toEqual({ success: true });
    await expect(
      stub.deleteRoomStorage({
        ...roomIdentity(stub),
        shouldDiscardFailedEffects: false,
      }),
    ).resolves.toEqual({ success: true });
    await expect(stub.getSnapshot(roomIdentity(stub))).resolves.toBeNull();
  });

  it('refuses deletion while any outbox effect remains', async () => {
    const stub = getStub();
    await initialize(stub);
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec(`
        INSERT INTO effect_outbox (
          id,
          origin_command_id,
          scope,
          game_type,
          effect_type,
          business_key,
          payload_json,
          status,
          attempt_count,
          available_at,
          created_revision,
          created_at,
          last_error
        ) VALUES (
          'failed-effect',
          'failed-command',
          'platform',
          'werewolf',
          'room.participant.seated',
          'failed-business-key',
          '{}',
          'failed',
          7,
          0,
          1,
          0,
          'delivery exhausted'
        )
      `);
    });

    await expect(
      stub.authorizeRoomDeletion({ ...roomIdentity(stub), actorUserId: 'host-1' }),
    ).resolves.toEqual({
      success: false,
      reason: 'room_effects_pending',
    });
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      expect(state.storage.sql.exec('SELECT COUNT(*) AS count FROM room_state').one()).toEqual({
        count: 1,
      });
      expect(state.storage.sql.exec('SELECT COUNT(*) AS count FROM effect_outbox').one()).toEqual({
        count: 1,
      });
    });

    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec("DELETE FROM effect_outbox WHERE id = 'failed-effect'");
    });
    await expect(
      stub.authorizeRoomDeletion({ ...roomIdentity(stub), actorUserId: 'host-1' }),
    ).resolves.toEqual({ success: true });
    await expect(
      stub.deleteRoomStorage({
        ...roomIdentity(stub),
        shouldDiscardFailedEffects: false,
      }),
    ).resolves.toEqual({ success: true });
    await expect(stub.getSnapshot(roomIdentity(stub))).resolves.toBeNull();
  });

  function acceptTestSocket(state: DurableObjectState, userId: string, connectedAtMs = Date.now()) {
    const sockets = new WebSocketPair();
    // Mirrors RoomGateway.accept(): tag plus attachment.
    state.acceptWebSocket(sockets[1], [`user:${userId}`]);
    sockets[1].serializeAttachment({ userId, connectedAtMs });
    const messages: unknown[] = [];
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      sockets[0].addEventListener('close', (event) =>
        resolve({ code: event.code, reason: event.reason }),
      );
    });
    sockets[0].addEventListener('message', (event) => {
      if (typeof event.data !== 'string') throw new Error('Expected text frame');
      messages.push(JSON.parse(event.data));
    });
    sockets[0].accept();
    return { client: sockets[0], server: sockets[1], messages, closed };
  }

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it.each(['werewolf', 'spotmatch'] as const)(
    'preserves the %s commit and sender receipt when a bystander send fails',
    async (gameType) => {
      const stub = getStub();
      const identity = roomIdentity(stub);
      await initializeTestRoom(stub, {
        ...identity,
        gameType,
        hostUserId: 'host-1',
        config:
          gameType === 'werewolf' ? { templateRoles: TEMPLATE_ROLES } : DEFAULT_SPOTMATCH_CONFIG,
      });
      await runInDurableObject(stub, async (instance: GameRoom, state) => {
        const failed = acceptTestSocket(state, 'spectator');
        const sender = acceptTestSocket(state, 'host-1');
        const viewer = acceptTestSocket(state, 'player-1');
        const traffic = vi.spyOn(realtimeTraffic, 'recordRealtimeTraffic');
        const send = vi.spyOn(failed.server, 'send').mockImplementation(() => {
          throw new TypeError('send failed');
        });
        try {
          const command = { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } };
          const commandId = 'seat-with-broken-peer';
          await instance.webSocketMessage(
            sender.server,
            JSON.stringify(createCommandFrame('werewolf', commandId, ROOM_CODE, command, null)),
          );
          await settle();
          expect(send).toHaveBeenCalledOnce();
          const replay = await instance.dispatchUserCommand({
            ...identity,
            actorUserId: 'host-1',
            controlledSeat: null,
            commandId,
            command,
          });
          if (replay.kind !== 'decided' || replay.result.kind !== 'committed') {
            throw new Error('Missing committed receipt');
          }
          expect(replay.isReplay).toBe(true);
          expect((await instance.getSnapshot(identity))?.revision).toBe(2);
          expect(sender.messages[1]).toEqual({
            type: 'COMMAND_RESULT',
            commandId,
            outcome: 'decided',
            result: replay.result,
          });
          const update = { type: 'STATE_UPDATE', snapshot: { revision: 2, gameType } };
          expect(sender.messages[0]).toMatchObject(update);
          expect(viewer.messages).toMatchObject([update]);
          await expect(failed.closed).resolves.toEqual({ code: 1011, reason: 'send_failed' });
          expect(failed.messages).toEqual([]);
          const deliveries = traffic.mock.calls.flatMap(([, event]) =>
            Array.from({ length: event.deliveryCount }, () => event.messageType),
          );
          expect(deliveries).toEqual(['COMMAND', 'STATE_UPDATE', 'STATE_UPDATE', 'COMMAND_RESULT']);
        } finally {
          send.mockRestore();
          traffic.mockRestore();
          failed.client.close();
          sender.client.close();
          viewer.client.close();
        }
      });
    },
  );

  it('delivers the same committed snapshot to the seated player and observer', async () => {
    const stub = getStub();
    await initialize(stub);
    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      const host = acceptTestSocket(state, 'host-1');
      const player = acceptTestSocket(state, 'player-1');
      try {
        const receipt = requireCommitted(
          await instance.dispatchUserCommand({
            ...roomIdentity(stub),
            actorUserId: 'host-1',
            controlledSeat: null,
            commandId: 'shared-broadcast',
            command: { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } },
          }),
        );
        await settle();
        expect(host.messages).toEqual([
          {
            type: 'STATE_UPDATE',
            commandType: null,
            snapshot: receipt.result.snapshot,
          },
        ]);
        expect(player.messages).toEqual(host.messages);
        expect(receipt.result.snapshot.state.roster[0]).toMatchObject({ userId: 'host-1' });
      } finally {
        host.client.close();
        player.client.close();
      }
    });
  });

  it('closes 1002 on a client frame the protocol does not define', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      const socket = acceptTestSocket(state, 'host-1');
      await instance.webSocketMessage(
        socket.server,
        JSON.stringify({ type: 'USER_EVENT_ACK', eventId: 'socket-event' }),
      );
      await expect(socket.closed).resolves.toEqual({
        code: REALTIME_CLOSE_CODE.PROTOCOL_ERROR,
        reason: 'protocol_error',
      });
    });
  });

  it('answers SYNC with a snapshot when the client holds no revision', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      const socket = acceptTestSocket(state, 'host-1');
      await instance.webSocketMessage(
        socket.server,
        JSON.stringify(createSyncFrame('werewolf', 'sync-request-1', null)),
      );
      await settle();
      const frame = parseServerFrame(socket.messages.at(-1), WEREWOLF_STATE_CODEC);
      expect(frame).toMatchObject({
        type: 'SYNC_RESULT',
        requestId: 'sync-request-1',
        outcome: 'snapshot',
        snapshot: { revision: 1 },
      });
      socket.client.close();
    });
  });

  it('answers SYNC with current when the client already holds the latest revision', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      const socket = acceptTestSocket(state, 'host-1');
      await instance.webSocketMessage(
        socket.server,
        JSON.stringify(createSyncFrame('werewolf', 'sync-request-2', 1)),
      );
      await settle();
      expect(parseServerFrame(socket.messages.at(-1), WEREWOLF_STATE_CODEC)).toEqual({
        type: 'SYNC_RESULT',
        requestId: 'sync-request-2',
        outcome: 'current',
        revision: 1,
      });
      socket.client.close();
    });
  });

  it('closes with 4003 when an initialized room has no authoritative snapshot', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      state.storage.sql.exec('DELETE FROM room_state');
      const socket = acceptTestSocket(state, 'host-1');
      await instance.webSocketMessage(
        socket.server,
        JSON.stringify(createSyncFrame('werewolf', 'missing-snapshot-request', null)),
      );
      await expect(socket.closed).resolves.toEqual({
        code: REALTIME_CLOSE_CODE.STATE_UNAVAILABLE,
        reason: 'state_unavailable',
      });
    });
  });

  it('arms the sweep alarm on admission and answers SYNC without any presence frame', async () => {
    const stub = getStub();
    await initialize(stub);
    await enqueueUserEvent(env.DB, {
      userId: 'host-1',
      eventId: 'offline-event',
      message: { type: 'SETTLE_RESULT', eventId: 'offline-event', settlementId: 'game-1' },
    });

    const acceptedAt = Date.now();
    const response = await stub.fetch(
      new Request(
        `https://room.test/websocket?roomCode=${ROOM_CODE}&roomId=${encodeURIComponent(
          stub.id.toString(),
        )}&creationId=creation-1&userId=host-1`,
        { headers: { Upgrade: 'websocket' } },
      ),
    );
    expect(response.status).toBe(101);
    const socket = response.webSocket;
    if (socket === null) throw new Error('Expected a WebSocket upgrade response');
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      const alarmAt = await state.storage.getAlarm();
      if (alarmAt === null) throw new Error('Expected the sweep alarm to be armed on accept');
      expect(alarmAt).toBeGreaterThanOrEqual(acceptedAt + 2 * STALE_SOCKET_SWEEP_INTERVAL_MS);
      expect(alarmAt).toBeLessThanOrEqual(Date.now() + 2 * STALE_SOCKET_SWEEP_INTERVAL_MS);
    });
    const frames: unknown[] = [];
    const received = (count: number) =>
      new Promise<void>((resolve) => {
        const check = () => {
          if (frames.length >= count) resolve();
        };
        socket.addEventListener('message', (event) => {
          if (typeof event.data !== 'string') throw new Error('Expected text frame');
          frames.push(JSON.parse(event.data));
          check();
        });
        check();
      });
    socket.accept();

    socket.send(JSON.stringify(createSyncFrame('werewolf', 'account-independent-sync', null)));
    await received(1);
    const parsed = frames.map((frame) => parseServerFrame(frame, WEREWOLF_STATE_CODEC));
    expect(parsed[0]).toMatchObject({
      type: 'SYNC_RESULT',
      requestId: 'account-independent-sync',
      outcome: 'snapshot',
      snapshot: { revision: 1 },
    });
    // The inbox row stays untouched: account events travel over HTTP, never the room socket.
    expect(
      await env.DB.prepare(
        "SELECT event_id FROM user_event_inbox WHERE event_id = 'offline-event'",
      ).first(),
    ).not.toBeNull();
    socket.close();
  });

  function admissionRequest(stub: DurableObjectStub<GameRoom>): Request {
    return new Request(
      `https://room.test/websocket?roomCode=${ROOM_CODE}&roomId=${encodeURIComponent(
        stub.id.toString(),
      )}&creationId=creation-1&userId=host-1`,
      { headers: { Upgrade: 'websocket' } },
    );
  }

  async function admissionClose(response: Response): Promise<{ code: number; reason: string }> {
    expect(response.status).toBe(101);
    const socket = response.webSocket;
    if (socket === null) throw new Error('Expected a WebSocket upgrade response');
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      socket.addEventListener('close', (event) =>
        resolve({ code: event.code, reason: event.reason }),
      );
    });
    socket.accept();
    return closed;
  }

  it('retires same-schema legacy rooms before decoding and drains only committed external facts', async () => {
    const stub = getStub();
    await initialize(stub);
    const closed = admissionClose(await stub.fetch(admissionRequest(stub)));
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.kv.delete('room.format');
      state.storage.sql.exec(
        `UPDATE room_state SET game_state = json_set(game_state, '$.sheriffElection',json('{"phase":"result"}'))`,
      );
      for (const [scope, effect] of [
        [
          'game',
          {
            type: 'werewolf.settle.due',
            payload: { gameSequence: 1, phase: 'firstVote', deadlineAt: 1 },
          },
        ],
        [
          'platform',
          {
            type: 'platform.room.participantJoined',
            roomCode: ROOM_CODE,
            userId: 'host-1',
            joinedAtMs: 1000,
          },
        ],
      ] as const) {
        state.storage.sql.exec(
          `INSERT INTO effect_outbox (
          id,origin_command_id,scope,game_type,effect_type,business_key,payload_json,
          status,attempt_count,available_at,created_revision,created_at
        ) VALUES (?, 'old', ?, 'werewolf', ?, ?, ?, 'pending', 0, 1, 1, 1)`,
          effect.type,
          scope,
          effect.type,
          effect.type,
          JSON.stringify(effect),
        );
      }
      await expect(initializeRoomStorage(state.storage)).resolves.toBe('retired');
    });
    await evictDurableObject(stub);
    const expired = { code: REALTIME_CLOSE_CODE.ROOM_DELETED, reason: 'room_deleted' };
    await expect(admissionClose(await stub.fetch(admissionRequest(stub)))).resolves.toEqual(
      expired,
    );
    await expect(closed).resolves.toEqual(expired);
    await expect(stub.getSnapshot(roomIdentity(stub))).resolves.toBeNull();
    await expect(initialize(stub)).resolves.toEqual({ success: false, reason: REASON_NO_STATE });
    await expect(
      dispatch(stub, {
        commandId: 'old',
        actorUserId: 'host-1',
        command: { type: 'werewolf.roles.assign', gameSequence: 0 },
      }),
    ).resolves.toEqual({ kind: 'unavailable', reason: REASON_NO_STATE });
    await runDurableObjectAlarm(stub);
    await vi.waitFor(async () => {
      expect(
        await env.DB.prepare('SELECT status FROM rooms WHERE id = ?')
          .bind(stub.id.toString())
          .first(),
      ).toEqual({ status: 'deleting' });
      expect(
        await env.DB.prepare('SELECT user_id FROM room_participants WHERE room_id = ?')
          .bind(stub.id.toString())
          .first(),
      ).toEqual({ user_id: 'host-1' });
      await runInDurableObject(stub, async (_instance: GameRoom, state) => {
        expect(state.storage.sql.exec('SELECT * FROM effect_outbox').toArray()).toEqual([]);
        expect(state.storage.sql.exec('SELECT revision FROM room_state').one()).toEqual({
          revision: 1,
        });
      });
    });
    await evictDurableObject(stub);
    await expect(admissionClose(await stub.fetch(admissionRequest(stub)))).resolves.toEqual(
      expired,
    );
    await expect(
      stub.deleteRoomStorage({ ...roomIdentity(stub), shouldDiscardFailedEffects: true }),
    ).resolves.toEqual({ success: true });
    await env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(stub.id.toString()).run();
    const fresh = getStub();
    expect(await initialize(fresh, 'new')).toMatchObject({ success: true, isReplay: false });
    await evictDurableObject(fresh);
    expect(await initialize(fresh, 'new')).toMatchObject({ success: true, isReplay: true });
    expect(await stub.getSnapshot(roomIdentity(stub))).toBeNull();
    expect(await fresh.getSnapshot(roomIdentity(fresh, 'new'))).toMatchObject({ revision: 1 });
  });

  it('re-arms the alarm for a parked future effect when the room wakes after eviction', async () => {
    const stub = getStub();
    await initialize(stub);
    const deliverAt = Date.now() + 10 * 60_000;
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec(
        `INSERT INTO effect_outbox (
          id, origin_command_id, scope, game_type, effect_type, business_key, payload_json,
          status, attempt_count, available_at, created_revision, created_at
        ) VALUES ('parked', 'origin', 'game', 'werewolf', 'werewolf.settle.due', 'parked', '{}',
          'pending', 0, ?, 1, ?)`,
        deliverAt,
        Date.now(),
      );
      await state.storage.deleteAlarm();
    });

    await evictDurableObject(stub);

    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      expect(await state.storage.getAlarm()).toBe(deliverAt);
    });
  });

  it('closes every socket with 4000 when the room storage is deleted and disarms the alarm', async ({
    onTestFinished,
  }) => {
    const stub = getStub();
    await initialize(stub);
    const capture = vi.spyOn(Sentry, 'captureException');
    onTestFinished(() => capture.mockRestore());
    const closed = admissionClose(await stub.fetch(admissionRequest(stub)));
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      expect(await state.storage.getAlarm()).not.toBeNull();
    });

    await expect(
      stub.deleteRoomStorage({ ...roomIdentity(stub), shouldDiscardFailedEffects: false }),
    ).resolves.toEqual({ success: true });
    await expect(closed).resolves.toEqual({
      code: REALTIME_CLOSE_CODE.ROOM_DELETED,
      reason: 'room_deleted',
    });
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      expect(await state.storage.getAlarm()).toBeNull();
    });
    // A late admission after deletion is terminal too, never an opaque 1006.
    await expect(admissionClose(await stub.fetch(admissionRequest(stub)))).resolves.toEqual({
      code: REALTIME_CLOSE_CODE.ROOM_DELETED,
      reason: 'room_deleted',
    });
    expect(capture).not.toHaveBeenCalled();
  });

  it('closes sockets with 4000 even when outstanding effects delay the storage deletion', async () => {
    const stub = getStub();
    await initialize(stub);
    const closed = admissionClose(await stub.fetch(admissionRequest(stub)));
    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      state.storage.sql.exec(`
        INSERT INTO effect_outbox (
          id, origin_command_id, scope, game_type, effect_type, business_key,
          payload_json, status, attempt_count, available_at, created_revision,
          created_at, last_error
        ) VALUES (
          'pending-effect', 'pending-command', 'platform', 'werewolf',
          'room.participant.seated', 'pending-business-key', '{}', 'pending',
          1, ${Date.now() + 60_000}, 1, 0, NULL
        )
      `);
      const queued = instance.dispatchInternalCommand({
        ...roomIdentity(stub),
        commandId: 'queued-system',
        systemActorId: 'external',
        command: { type: 'room.seat.fillBots' },
      });
      await expect(
        instance.deleteRoomStorage({
          ...roomIdentity(stub),
          shouldDiscardFailedEffects: false,
        }),
      ).resolves.toEqual({ success: false, reason: 'room_effects_pending' });
      await expect(queued).resolves.toEqual({ kind: 'unavailable', reason: REASON_NO_STATE });
      expect(state.storage.sql.exec('SELECT command_id FROM command_receipts').toArray()).toEqual(
        [],
      );
    });
    await expect(closed).resolves.toEqual({
      code: REALTIME_CLOSE_CODE.ROOM_DELETED,
      reason: 'room_deleted',
    });
    await expect(stub.getSnapshot(roomIdentity(stub))).resolves.not.toBeNull();
    const lateCommand = () =>
      dispatch(stub, {
        commandId: 'late-seat',
        actorUserId: 'host-1',
        command: { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } },
      });
    await expect(lateCommand()).resolves.toEqual({ kind: 'unavailable', reason: REASON_NO_STATE });
    await expect(
      stub.dispatchInternalCommand({
        ...roomIdentity(stub),
        commandId: 'late-system',
        systemActorId: 'external',
        command: { type: 'room.seat.fillBots' },
      }),
    ).resolves.toEqual({ kind: 'unavailable', reason: REASON_NO_STATE });
    await evictDurableObject(stub);
    await expect(lateCommand()).resolves.toEqual({ kind: 'unavailable', reason: REASON_NO_STATE });
    await expect(admissionClose(await stub.fetch(admissionRequest(stub)))).resolves.toEqual({
      code: REALTIME_CLOSE_CODE.ROOM_DELETED,
      reason: 'room_deleted',
    });
    expect((await stub.getSnapshot(roomIdentity(stub)))?.revision).toBe(1);
  });

  it('rejects a mismatched admission identity without reporting missing state', async ({
    onTestFinished,
  }) => {
    const stub = getStub();
    await initialize(stub);
    const capture = vi.spyOn(Sentry, 'captureException');
    onTestFinished(() => capture.mockRestore());
    const request = admissionRequest(stub);
    const url = new URL(request.url);
    url.searchParams.set('creationId', 'other-creation');
    await expect(stub.fetch(new Request(url, request))).rejects.toThrow(
      'Room identity does not match Durable Object storage',
    );
    expect(capture).not.toHaveBeenCalled();
  });

  it('closes 4003 and reports missing admission state once with only room and phase context', async ({
    onTestFinished,
  }) => {
    const stub = getStub();
    const capture = vi.spyOn(Sentry, 'captureException');
    const errors = vi.spyOn(console, 'error');
    onTestFinished(() => {
      capture.mockRestore();
      errors.mockRestore();
    });
    // Never initialized: the same object a discarded-schema room ends up as.
    await expect(admissionClose(await stub.fetch(admissionRequest(stub)))).resolves.toEqual({
      code: REALTIME_CLOSE_CODE.STATE_UNAVAILABLE,
      reason: 'state_unavailable',
    });
    const message = 'Room socket admission found no authoritative state';
    const context = { phase: 'admission', roomCode: ROOM_CODE, roomId: stub.id.toString() };
    expect(capture).toHaveBeenCalledExactlyOnceWith(new Error(message), {
      tags: { module: 'GameRoom' },
      extra: context,
    });
    expect(errors).toHaveBeenCalledTimes(1);
    const line: unknown = errors.mock.calls[0][0];
    if (typeof line !== 'string') throw new Error('Expected a structured error log');
    expect(JSON.parse(line)).toEqual({
      level: 'error',
      module: 'GameRoom',
      msg: message,
      ...context,
    });
  });

  it('sweep closes a socket with no keepalive for 60s and sends nothing to the survivors', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      const host = acceptTestSocket(state, 'host-1');
      const stale = acceptTestSocket(state, 'player-1', Date.now() - 61_000);

      await instance.alarm();
      await settle();

      await expect(stale.closed).resolves.toEqual({ code: 1001, reason: 'keepalive_timeout' });
      expect(host.messages).toEqual([]);
      // The surviving socket keeps the sweep armed.
      const alarmAt = await state.storage.getAlarm();
      if (alarmAt === null) throw new Error('Expected the sweep alarm to stay armed');
      expect(alarmAt).toBeLessThanOrEqual(Date.now() + 2 * STALE_SOCKET_SWEEP_INTERVAL_MS);

      // The next sweep still sends nothing.
      await instance.alarm();
      await settle();
      expect(host.messages).toHaveLength(0);
      host.client.close();
    });
  });

  it('sweep disarms the alarm once no open socket remains and the outbox is empty', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      const stale = acceptTestSocket(state, 'player-1', Date.now() - 61_000);
      await instance.alarm();
      await expect(stale.closed).resolves.toEqual({ code: 1001, reason: 'keepalive_timeout' });
      expect(await state.storage.getAlarm()).toBeNull();
    });
  });
});
