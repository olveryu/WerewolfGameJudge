/** Generic room HTTP authentication, saga creation, command, and deletion contracts. */

import { parseToolboxState } from '@game-judge/game-engine/games/toolbox/public';
import { WEREWOLF_STATE_CODEC } from '@game-judge/game-engine/games/werewolf/public';
import { parseRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import {
  REASON_COMMAND_ID_CONFLICT,
  REASON_ROOM_AUTHORITY_LOST,
  REASON_ROOM_INITIALIZATION_CONFLICT,
} from '@game-judge/game-engine/platform/protocol/reasons';
import { isRoomCode } from '@game-judge/game-engine/platform/protocol/roomCode';
import {
  createCommandFrame,
  parseServerFrame,
} from '@game-judge/game-engine/platform/realtime/protocol';
import { env, evictDurableObject, runInDurableObject, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { attemptsThatExhaust, ROOM_LOOKUP_LIMIT } from '../../../../test/rateLimitBudget';
import * as alarm from '../../commands/roomAlarm';
import * as rateLimit from '../../http/rateLimit';
import type { GameRoomRuntime as GameRoom } from '../GameRoomRuntime';
import * as directory from '../roomDirectory';
import { beginRoomDeletion, findRoomByCreationId } from '../roomDirectory';
import { resumeRoomDeletion } from '../roomSaga';

interface AuthResponse {
  access_token: string;
  user: { id: string };
}

interface CreateRoomResponse {
  room: {
    roomCode: string;
    roomId: string;
    gameType: 'werewolf';
    hostUserId: string;
    createdAt: string;
  };
}

const TEMPLATE_ROLES = ['wolf', 'seer', 'villager', 'villager'] as const;

/** Distinct client addresses so anonymous sign-up budgets never collide across tests. */
let clientIpCounter = 0;
function nextClientIp(): string {
  clientIpCounter += 1;
  return `203.0.113.${clientIpCounter % 200}`;
}

async function postJson(path: string, body: unknown, token?: string): Promise<Response> {
  // SELF.fetch bypasses the edge; the Worker requires the header Cloudflare always sets.
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'CF-Connecting-IP': nextClientIp(),
  };
  if (token !== undefined) headers.Authorization = `Bearer ${token}`;
  return SELF.fetch(`https://test.local${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

async function createAnonymousUser(): Promise<AuthResponse> {
  const response = await postJson('/auth/anonymous', {});
  if (!response.ok) {
    throw new Error(`Anonymous authentication failed with HTTP ${response.status}`);
  }
  return response.json<AuthResponse>();
}

async function createRoom(
  auth: AuthResponse,
  creationId: string,
  templateRoles: readonly string[] = TEMPLATE_ROLES,
): Promise<Response> {
  return postJson(
    '/room/create',
    {
      gameType: 'werewolf',
      config: { templateRoles },
      creationId,
    },
    auth.access_token,
  );
}

async function createActiveRoom(
  auth: AuthResponse,
  creationId: string,
): Promise<CreateRoomResponse> {
  const response = await createRoom(auth, creationId);
  expect(response.status).toBe(200);
  return response.json<CreateRoomResponse>();
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM room_participants').run();
  await env.DB.prepare('DELETE FROM room_game_starts').run();
  await env.DB.prepare('DELETE FROM rooms').run();
});

afterEach(deleteCurrentRoomAlarms);

describe('POST /room/create', () => {
  it('ends a lost active creation only after an incompatible wake discards its state', async () => {
    const auth = await createAnonymousUser();
    const creationId = 'lost-on-wake';
    const first = await createRoom(auth, creationId);
    expect(first.status).toBe(200);
    await first.body?.cancel();
    const active = await findRoomByCreationId(env, creationId);
    if (active?.status !== 'active') throw new Error('Expected an active room');
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(active.id));
    await evictDurableObject(stub);
    expect((await createActiveRoom(auth, creationId)).room.roomId).toBe(active.id);
    await runInDurableObject(stub, (_room, state) => {
      state.storage.sql.exec('ALTER TABLE room_state ADD COLUMN obsolete TEXT');
    });
    await evictDurableObject(stub);

    const retry = await createRoom(auth, creationId);
    expect(retry.status).toBe(409);
    expect(await retry.json()).toEqual({ success: false, reason: REASON_ROOM_AUTHORITY_LOST });
    expect(await findRoomByCreationId(env, creationId)).toEqual(active);
    await expect(
      stub.getSnapshot({ roomId: active.id, roomCode: active.code, creationId }),
    ).resolves.toBeNull();
  });

  it('keeps a failed authority read retryable and replays the original room', async () => {
    const auth = await createAnonymousUser();
    const creationId = 'unreadable-active';
    const first = await createActiveRoom(auth, creationId);
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(first.room.roomId));
    await runInDurableObject(stub, (_room, state) => {
      state.storage.sql.exec('ALTER TABLE room_state RENAME TO offline');
    });
    try {
      const retry = await createRoom(auth, creationId);
      expect(retry.status).toBe(500);
      expect(await retry.json()).toEqual({ success: false, reason: 'INTERNAL_ERROR' });
    } finally {
      await runInDurableObject(stub, (_room, state) => {
        state.storage.sql.exec('ALTER TABLE offline RENAME TO room_state');
      });
    }
    expect(await createActiveRoom(auth, creationId)).toEqual(first);
  });

  it('creates and replays a toolbox room with the host profile', async () => {
    const auth = await createAnonymousUser();
    const payload = {
      gameType: 'toolbox',
      creationId: 'toolbox-create-profile',
      config: {
        config: {
          tools: ['dice'],
          identity: { identities: [], cardsPerPlayer: 1 },
        },
        hostProfile: { displayName: '房主', avatarUrl: '/avatar.png' },
      },
    };
    const response = await postJson('/room/create', payload, auth.access_token);
    expect(response.status).toBe(200);
    const body = await response.json<{ room: { roomId: string; roomCode: string } }>();
    const replay = await postJson('/room/create', payload, auth.access_token);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(body);
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(body.room.roomId));
    const snapshot = await stub.getSnapshot({
      roomId: body.room.roomId,
      roomCode: body.room.roomCode,
      creationId: payload.creationId,
    });
    if (snapshot === null) throw new Error('Expected initialized toolbox room');
    expect(parseToolboxState(snapshot.state)).toMatchObject({
      hostUserId: auth.user.id,
      memberUserIds: [auth.user.id],
      profiles: [{ userId: auth.user.id, profile: payload.config.hostProfile }],
      phase: { kind: 'preparing', seatedUserIds: [auth.user.id] },
    });
    const update = await postJson(
      '/room/command',
      {
        roomId: body.room.roomId,
        roomCode: body.room.roomCode,
        commandId: 'toolbox-clear-avatar',
        controlledSeat: null,
        command: {
          type: 'room.profile.update',
          profile: { displayName: undefined, avatarUrl: '' },
        },
      },
      auth.access_token,
    );
    expect(update.status).toBe(200);
    const updated = await stub.getSnapshot({
      roomId: body.room.roomId,
      roomCode: body.room.roomCode,
      creationId: payload.creationId,
    });
    if (updated === null) throw new Error('Expected updated toolbox room');
    expect(parseToolboxState(updated.state).profiles).toMatchObject([
      { userId: auth.user.id, profile: { displayName: '房主', avatarUrl: '' } },
    ]);
    const invalid = await postJson(
      '/room/create',
      {
        ...payload,
        creationId: 'toolbox-invalid-profile',
        config: { ...payload.config, hostProfile: { displayName: '  ' } },
      },
      auth.access_token,
    );
    expect(invalid.status).toBe(400);
  });

  it('allocates the public code and creates server-authored state', async () => {
    const auth = await createAnonymousUser();
    const body = await createActiveRoom(auth, 'create-generic-1');

    expect(isRoomCode(body.room.roomCode)).toBe(true);
    expect(body.room).toMatchObject({
      gameType: 'werewolf',
      hostUserId: auth.user.id,
    });
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(body.room.roomId));
    const snapshot = await stub.getSnapshot({
      roomCode: body.room.roomCode,
      roomId: body.room.roomId,
      creationId: 'create-generic-1',
    });
    if (snapshot === null) throw new Error('Expected initialized room snapshot');
    expect(WEREWOLF_STATE_CODEC.parse(snapshot.state)).toMatchObject({
      roomCode: body.room.roomCode,
      hostUserId: auth.user.id,
      gameType: 'werewolf',
      templateRoles: TEMPLATE_ROLES,
    });
    expect(snapshot.revision).toBe(1);

    // Knowing the code authorizes watching the room; the lookup itself still needs a session.
    expect((await postJson('/room/get', { roomCode: body.room.roomCode })).status).toBe(401);
    const directory = await postJson(
      '/room/get',
      { roomCode: body.room.roomCode },
      auth.access_token,
    );
    expect(await directory.json()).toEqual({ room: body.room });
    const codes = {
      roomCodes: [
        body.room.roomCode,
        body.room.roomCode === '1000' ? '1001' : '1000',
        body.room.roomCode,
      ],
    };
    expect((await postJson('/room/batch', codes)).status).toBe(401);
    const batch = await postJson('/room/batch', codes, auth.access_token);
    expect(await batch.json()).toEqual({ rooms: [body.room, null, body.room] });
    expect(
      (
        await postJson(
          '/room/batch',
          { roomCodes: [...codes.roomCodes, ...codes.roomCodes] },
          auth.access_token,
        )
      ).status,
    ).toBe(400);
  });

  it('looks up only the admitted prefix and distinguishes refusals from misses', async () => {
    const auth = await createAnonymousUser();
    const { room } = await createActiveRoom(auth, 'partial-directory');
    const missing = room.roomCode === '1000' ? '1001' : '1000';
    const budget = vi
      .spyOn(rateLimit, 'takeRateLimitToken')
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false);
    const lookup = vi.spyOn(directory, 'findActiveRooms');
    try {
      const roomCodes = [room.roomCode, missing, room.roomCode, '2345', '3456'];
      const response = await postJson('/room/batch', { roomCodes }, auth.access_token);
      const refusal = { success: false, reason: 'RATE_LIMITED' };
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ rooms: [room, null, refusal, refusal, refusal] });
      expect(budget.mock.calls.map(([, key]) => key)).toEqual(Array(3).fill(auth.user.id));
      expect(lookup.mock.calls.map(([, codes]) => codes)).toEqual([[room.roomCode, missing]]);
      const denied = await postJson('/room/batch', { roomCodes }, auth.access_token);
      expect(denied.status).toBe(429);
      expect(await denied.json()).toEqual(refusal);
      expect(lookup).toHaveBeenCalledOnce();
    } finally {
      budget.mockRestore();
      lookup.mockRestore();
    }
  });

  it('charges each item in a batch to the same lookup budget', async () => {
    const auth = await createAnonymousUser();
    for (let i = 0; i < Math.ceil(attemptsThatExhaust(ROOM_LOOKUP_LIMIT) / 5); i++) {
      const response = await postJson(
        '/room/batch',
        { roomCodes: Array(5).fill('1234') },
        auth.access_token,
      );
      if (response.status === 429) return;
      expect(response.status).toBe(200);
    }
    throw new Error('Batch lookups did not exhaust the per-item budget');
  });

  it('throttles room lookups per user so 4-digit codes cannot be enumerated', async () => {
    const auth = await createAnonymousUser();
    let throttled: Response | null = null;
    const attempts = attemptsThatExhaust(ROOM_LOOKUP_LIMIT);
    for (let attempt = 0; attempt < attempts && throttled === null; attempt += 1) {
      const response = await postJson('/room/get', { roomCode: '1234' }, auth.access_token);
      if (response.status === 429) throttled = response;
      else expect(response.status).toBe(200);
    }
    if (throttled === null) throw new Error('Expected the lookup budget to run out');
    expect(await throttled.json()).toEqual({ success: false, reason: 'RATE_LIMITED' });

    // Another user has their own budget.
    const other = await createAnonymousUser();
    expect((await postJson('/room/get', { roomCode: '1234' }, other.access_token)).status).toBe(
      200,
    );
  });

  it('rejects client routing fields, unknown games, and invalid config before D1 claim', async () => {
    const auth = await createAnonymousUser();
    const clientRouting = await postJson(
      '/room/create',
      {
        roomCode: '1234',
        gameType: 'werewolf',
        config: { templateRoles: TEMPLATE_ROLES },
        creationId: 'invalid-create-routing',
        initialState: { hostUserId: 'forged' },
      },
      auth.access_token,
    );
    const unknownGame = await postJson(
      '/room/create',
      { gameType: 'unknown-game', config: {}, creationId: 'invalid-create-game' },
      auth.access_token,
    );
    const invalidConfig = await createRoom(auth, 'invalid-create-config', []);

    expect(clientRouting.status).toBe(400);
    expect(unknownGame.status).toBe(400);
    expect(invalidConfig.status).toBe(400);
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM rooms').first<{
      count: number;
    }>();
    expect(count?.count).toBe(0);
  });

  it('replays the exact creation identity and rejects changed actor or config', async () => {
    const host = await createAnonymousUser();
    const other = await createAnonymousUser();
    const first = await createActiveRoom(host, 'stable-creation');
    const replayResponse = await createRoom(host, 'stable-creation');
    expect(replayResponse.status).toBe(200);
    expect(await replayResponse.json()).toEqual(first);

    const changedActor = await createRoom(other, 'stable-creation');
    expect(changedActor.status).toBe(409);
    expect(await changedActor.json()).toEqual({
      success: false,
      reason: REASON_ROOM_INITIALIZATION_CONFLICT,
    });
    const changedConfig = await createRoom(host, 'stable-creation', [
      'wolf',
      'villager',
      'villager',
      'villager',
    ]);
    expect(changedConfig.status).toBe(409);
  });
});

describe('POST /room/command', () => {
  it('shares one decision and broadcast between HTTP and a concurrent socket command', async () => {
    const auth = await createAnonymousUser();
    const creationId = 'cross-transport';
    const {
      room: { roomCode, roomId },
    } = await createActiveRoom(auth, creationId);
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(roomId));
    const url = new URL('https://room.test/websocket');
    url.search = new URLSearchParams({
      roomCode,
      roomId,
      creationId,
      userId: auth.user.id,
    }).toString();
    const { webSocket } = await stub.fetch(url, { headers: { Upgrade: 'websocket' } });
    if (!webSocket) throw new Error('Missing socket');
    const commandId = 'both';
    const command = { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } };
    const updates: unknown[] = [];
    const socketResult = new Promise<unknown>((resolve) => {
      webSocket.addEventListener('message', ({ data }) => {
        if (typeof data !== 'string') throw new Error('Expected text');
        const frame = parseServerFrame(JSON.parse(data), WEREWOLF_STATE_CODEC);
        if (frame.type === 'STATE_UPDATE') updates.push(frame);
        if (frame.type === 'COMMAND_RESULT' && frame.outcome === 'decided') resolve(frame.result);
      });
    });
    webSocket.accept();
    const wake = vi.spyOn(alarm, 'requestWakeNoLaterThan').mockResolvedValue(undefined);
    try {
      const http = postJson(
        '/room/command',
        { roomCode, roomId, commandId, controlledSeat: null, command },
        auth.access_token,
      );
      webSocket.send(
        JSON.stringify(createCommandFrame('werewolf', commandId, roomCode, command, null)),
      );
      const [response, result] = await Promise.all([http, socketResult]);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(result);
      expect(result).toMatchObject({ kind: 'committed', snapshot: { revision: 2 } });
      expect(updates).toMatchObject([{ snapshot: { revision: 2 } }]);
      await runInDurableObject(stub, (_instance, state) => {
        expect(
          state.storage.sql
            .exec('SELECT revision FROM command_receipts WHERE command_id = ?', commandId)
            .one(),
        ).toEqual({ revision: 2 });
        expect(
          state.storage.sql
            .exec('SELECT effect_type FROM effect_outbox WHERE origin_command_id = ?', commandId)
            .one(),
        ).toEqual({ effect_type: 'platform.room.participantJoined' });
      });
    } finally {
      wake.mockRestore();
      webSocket.close();
    }
  });

  it('requires auth and derives the seated user only from the token', async () => {
    const host = await createAnonymousUser();
    const player = await createAnonymousUser();
    const created = await createActiveRoom(host, 'command-auth-create');
    const command = {
      roomCode: created.room.roomCode,
      roomId: created.room.roomId,
      commandId: 'player-seat',
      controlledSeat: null,
      command: {
        type: 'room.seat.take',
        seat: 1,
        profile: { displayName: '玩家' },
      },
    };

    expect((await postJson('/room/command', command)).status).toBe(401);
    const forged = await postJson(
      '/room/command',
      { ...command, actorUserId: host.user.id },
      player.access_token,
    );
    expect(forged.status).toBe(400);

    const response = await postJson('/room/command', command, player.access_token);
    expect(response.status).toBe(200);
    const result = parseRoomCommandResult(await response.json(), WEREWOLF_STATE_CODEC);
    expect(result.kind).toBe('committed');
    if (result.kind !== 'committed') throw new Error(result.reason);
    expect(result.snapshot.state.roster[1]).toMatchObject({ userId: player.user.id });
  });

  it('returns unavailable transport status without fabricating a command decision', async () => {
    const auth = await createAnonymousUser();
    const response = await postJson(
      '/room/command',
      {
        roomCode: '9999',
        roomId: env.GAME_ROOM.newUniqueId().toString(),
        commandId: 'missing-room-command',
        controlledSeat: null,
        command: { type: 'room.seat.leave' },
      },
      auth.access_token,
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ success: false, reason: 'no_state' });
  });

  it('replays an identical command and decodes command ID conflicts as decisions', async () => {
    const auth = await createAnonymousUser();
    const created = await createActiveRoom(auth, 'command-replay-create');
    const command = {
      roomCode: created.room.roomCode,
      roomId: created.room.roomId,
      commandId: 'stable-command',
      controlledSeat: null,
      command: {
        type: 'room.seat.take',
        seat: 0,
        profile: { displayName: '房主' },
      },
    };

    const first = await postJson('/room/command', command, auth.access_token);
    const replay = await postJson('/room/command', command, auth.access_token);
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(await first.json());

    const conflict = await postJson(
      '/room/command',
      { ...command, command: { type: 'room.seat.leave' } },
      auth.access_token,
    );
    const conflictResult = parseRoomCommandResult(await conflict.json(), WEREWOLF_STATE_CODEC);
    expect(conflictResult).toEqual({
      kind: 'rejected',
      commandId: 'stable-command',
      reason: REASON_COMMAND_ID_CONFLICT,
    });
  });

  it('rejects a stale room instance after resolving a reusable public code', async () => {
    const auth = await createAnonymousUser();
    const created = await createActiveRoom(auth, 'stale-instance-create');
    const staleRoomId = env.GAME_ROOM.newUniqueId().toString();
    const staleLocator = { roomCode: created.room.roomCode, roomId: staleRoomId };

    const command = await postJson(
      '/room/command',
      {
        ...staleLocator,
        commandId: 'stale-instance-command',
        controlledSeat: null,
        command: { type: 'room.seat.leave' },
      },
      auth.access_token,
    );
    const deletion = await postJson('/room/delete', staleLocator, auth.access_token);

    for (const response of [command, deletion]) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        success: false,
        reason: 'room_instance_mismatch',
      });
    }
  });
});

describe('POST /room/delete', () => {
  it.each(['pending', 'expired', 'deleted'] as const)(
    'accounts for a pending host deletion when %s',
    async (race) => {
      const host = await createAnonymousUser();
      const other = await createAnonymousUser();
      const creationId = 'deleting-with-pending-effect';
      const {
        room: { roomCode, roomId },
      } = await createActiveRoom(host, creationId);
      const active = await findRoomByCreationId(env, creationId);
      if (active === null) throw new Error('Missing active room');
      await beginRoomDeletion(env, active, host.user.id, Date.now());
      const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(roomId));
      await runInDurableObject(stub, async (_instance: GameRoom, state) => {
        state.storage.sql.exec(
          `INSERT INTO effect_outbox (
          id, origin_command_id, scope, game_type, effect_type, business_key,
          payload_json, status, attempt_count, available_at, created_revision, created_at
        ) VALUES ('pending', 'command', 'platform', 'werewolf', 'platform.room.participantJoined',
          'user:host', '{}', 'pending', 0, ?, 1, 0)`,
          Date.now() + 600_000,
        );
      });
      const locator = { roomCode, roomId };
      expect((await postJson('/room/delete', locator, other.access_token)).status).toBe(403);
      const record = directory.recordRoomSagaFailure;
      const barrier = vi
        .spyOn(directory, 'recordRoomSagaFailure')
        .mockImplementationOnce(async (bindings, row, ...args) => {
          if (race === 'expired') {
            const now = Date.now();
            await directory.markExpiredRoomsDeleting(bindings, now, now, 1);
          } else if (race === 'deleted') {
            const instance = bindings.GAME_ROOM.get(bindings.GAME_ROOM.idFromString(roomId));
            await runInDurableObject(instance, (_room, state) => {
              state.storage.sql.exec("DELETE FROM effect_outbox WHERE id = 'pending'");
            });
            await resumeRoomDeletion(bindings, row, Date.now());
          }
          return record(bindings, row, ...args);
        });
      const pending = await postJson('/room/delete', locator, host.access_token).finally(() =>
        barrier.mockRestore(),
      );
      expect(pending.status).toBe(race === 'deleted' ? 200 : 202);
      expect(await pending.json()).toEqual({ success: true, pending: race !== 'deleted' });
      const current = await findRoomByCreationId(env, creationId);
      if (race === 'deleted') expect(current).toBeNull();
      else if (race === 'expired')
        expect(current).toMatchObject({
          deleteRequestedBy: directory.SYSTEM_ROOM_EXPIRY_ACTOR,
          reconciliationAttemptCount: 0,
          lastError: null,
        });
      else
        expect(current).toMatchObject({
          status: 'deleting',
          reconciliationAttemptCount: 1,
          lastError: `Room ${roomCode} deletion blocked: room_effects_pending`,
        });
      expect(await (await postJson('/room/get', { roomCode }, host.access_token)).json()).toEqual({
        room: null,
      });
    },
  );

  it('does not acknowledge a directory deletion failure as pending', async () => {
    const host = await createAnonymousUser();
    const creationId = 'directory-delete-interrupted';
    const {
      room: { roomCode, roomId },
    } = await createActiveRoom(host, creationId);
    await env.DB.prepare(
      `CREATE TRIGGER reject_room_delete BEFORE DELETE ON rooms
      BEGIN SELECT RAISE(ABORT, 'directory deletion interrupted'); END`,
    ).run();
    try {
      const failed = await postJson('/room/delete', { roomCode, roomId }, host.access_token);
      expect(failed.status).toBe(500);
      expect(await findRoomByCreationId(env, creationId)).toMatchObject({
        status: 'deleting',
        reconciliationAttemptCount: 1,
      });
    } finally {
      await env.DB.prepare('DROP TRIGGER reject_room_delete').run();
    }
    expect((await postJson('/room/delete', { roomCode, roomId }, host.access_token)).status).toBe(
      200,
    );
  });

  it('keeps an active room available until outstanding effects are resolved', async () => {
    const auth = await createAnonymousUser();
    const created = await createActiveRoom(auth, 'delete-outbox-create');
    const roomCode = created.room.roomCode;
    const roomId = created.room.roomId;
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(roomId));
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec(`
        INSERT INTO effect_outbox (
          id, origin_command_id, scope, game_type, effect_type, business_key,
          payload_json, status, attempt_count, available_at, created_revision,
          created_at, last_error
        ) VALUES (
          'failed-delete-effect', 'failed-delete-command', 'platform', 'werewolf',
          'room.participant.seated', 'failed-delete-business-key', '{}', 'failed',
          7, 0, 1, 0, 'delivery exhausted'
        )
      `);
    });

    const blocked = await postJson('/room/delete', { roomCode, roomId }, auth.access_token);
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toEqual({
      success: false,
      reason: 'room_effects_pending',
    });
    expect(
      await (await postJson('/room/get', { roomCode }, auth.access_token)).json(),
    ).toMatchObject({
      room: { roomCode },
    });

    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec("DELETE FROM effect_outbox WHERE id = 'failed-delete-effect'");
    });
    const deleted = await postJson('/room/delete', { roomCode, roomId }, auth.access_token);
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ success: true, pending: false });
    expect(await (await postJson('/room/get', { roomCode }, auth.access_token)).json()).toEqual({
      room: null,
    });
    await expect(
      stub.getSnapshot({ roomCode, roomId, creationId: 'delete-outbox-create' }),
    ).resolves.toBeNull();
  });
});
