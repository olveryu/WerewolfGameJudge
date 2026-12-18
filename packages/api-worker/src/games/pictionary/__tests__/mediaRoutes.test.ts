/** Pictionary media authorization integration through room commands, Durable Objects, and R2. */

import {
  createPictionaryCommand,
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryTaskForSeat,
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_WIDTH,
  PICTIONARY_STATE_CODEC,
  type PictionaryCommandInput,
  type PictionaryDrawingReservation,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { parseRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { env, runInDurableObject, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { createAnonymousSession } from '../../../../test/uploadTestSupport';
import { RoomStateStore } from '../../../platform/commands/RoomStateStore';
import type { GameRoomRuntime } from '../../../platform/room/GameRoomRuntime';
import { getWorkerGameModule } from '../../catalog';
import { matchingDrawingReplay } from '../mediaRoutes';

interface RoomIdentity {
  readonly roomCode: string;
  readonly roomId: string;
}

let commandSequence = 0;

async function postJson(path: string, body: unknown, token: string): Promise<Response> {
  return SELF.fetch(`https://test.local${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function createPictionaryRoom(token: string): Promise<RoomIdentity> {
  const response = await postJson(
    '/room/create',
    {
      gameType: 'pictionary',
      config: {
        ...DEFAULT_PICTIONARY_CONFIG,
        numberOfPlayers: 4,
        transitionDurationSeconds: 0,
        galleryItemDurationSeconds: null,
      },
      creationId: 'pictionary-media-bot-control',
    },
    token,
  );
  expect(response.status).toBe(200);
  const body = await response.json<{ readonly room: RoomIdentity }>();
  return body.room;
}

async function dispatchCommand(
  room: RoomIdentity,
  token: string,
  command: PictionaryCommandInput,
  controlledSeat: number | null,
): Promise<PictionaryState> {
  commandSequence += 1;
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(room.roomId));
  const snapshot = await stub.getSnapshot({ ...room, creationId: 'pictionary-media-bot-control' });
  if (snapshot === null) throw new Error('Pictionary test room is missing');
  const state = PICTIONARY_STATE_CODEC.parse(snapshot.state);
  const response = await postJson(
    '/room/command',
    {
      roomCode: room.roomCode,
      roomId: room.roomId,
      commandId: `pictionary-media-test:${commandSequence}`,
      controlledSeat,
      command: createPictionaryCommand(state, command, controlledSeat ?? 0),
    },
    token,
  );
  const body: unknown = await response.json();
  if (response.status !== 200) {
    throw new Error(`Room command returned HTTP ${response.status}: ${JSON.stringify(body)}`);
  }
  const result = parseRoomCommandResult(body, PICTIONARY_STATE_CODEC);
  if (result.kind !== 'committed') throw new Error(`Command rejected: ${result.reason}`);
  return result.snapshot.state;
}

/**
 * Advances the live phase through its parked settle row (alarm
 * path). For a transition: this fixture sets `transitionDurationSeconds: 0`, so the
 * transition row is already due the moment it is parked and the room
 * alarm drains it. If the runtime already fired the alarm between the
 * submits and this call, the drain is a no-op and the fresh read
 * below still returns the advanced phase — either way the phase has
 * moved on. No state or row is rewritten here.
 */
async function advancePhaseViaAlarm(room: RoomIdentity): Promise<PictionaryState> {
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(room.roomId));
  await runInDurableObject(stub, async (instance: GameRoomRuntime) => {
    await instance.alarm();
  });
  const snapshot = await stub.getSnapshot({ ...room, creationId: 'pictionary-media-bot-control' });
  if (snapshot === null) throw new Error('Pictionary test room is missing');
  return PICTIONARY_STATE_CODEC.parse(snapshot.state);
}

function createTestPng(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  bytes.set([73, 72, 68, 82], 12);
  const dimensions = new DataView(bytes.buffer);
  dimensions.setUint32(16, PICTIONARY_DRAWING_WIDTH);
  dimensions.setUint32(20, PICTIONARY_DRAWING_HEIGHT);
  return bytes;
}

function requireReservation(state: PictionaryState, seat: number): PictionaryDrawingReservation {
  const reservation = state.reservations.find((candidate) => candidate.authorSeat === seat);
  if (reservation === undefined) throw new Error(`Missing drawing reservation for seat ${seat}`);
  return reservation;
}

async function putDrawing(
  room: RoomIdentity,
  token: string,
  reservation: PictionaryDrawingReservation,
  controlledSeat: string | null,
  bytes = createTestPng(),
): Promise<Response> {
  const query = controlledSeat === null ? '' : `?controlledSeat=${controlledSeat}`;
  return SELF.fetch(
    `https://test.local/api/games/pictionary/rooms/${room.roomCode}/submissions/${reservation.submissionId}${query}`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
      body: bytes,
    },
  );
}

async function commitSeatDrawing(
  room: RoomIdentity,
  token: string,
  seat: number,
  controlledSeat: number | null,
): Promise<PictionaryState> {
  const reserved = await dispatchCommand(
    room,
    token,
    { type: 'pictionary.drawing.reserve' },
    controlledSeat,
  );
  const response = await putDrawing(
    room,
    token,
    requireReservation(reserved, seat),
    controlledSeat === null ? null : String(controlledSeat),
  );
  expect(response.status).toBe(200);
  const result = parseRoomCommandResult(await response.json(), PICTIONARY_STATE_CODEC);
  if (result.kind !== 'committed') throw new Error(`Drawing commit rejected: ${result.reason}`);
  return result.snapshot.state;
}

async function markEverySeatReady(
  room: RoomIdentity,
  token: string,
  state: PictionaryState,
): Promise<PictionaryState> {
  let nextState = state;
  for (let seat = 0; seat < nextState.config.numberOfPlayers; seat += 1) {
    nextState = await dispatchCommand(
      room,
      token,
      { type: 'pictionary.task.ready.set', isReady: true },
      seat === 0 ? null : seat,
    );
  }
  // Every seat done arms the 5 s settle countdown; collection starts when its parked row drains.
  const deadlineAt = nextState.deadlineAt;
  if (nextState.phase !== 'answering' || deadlineAt === null) {
    throw new Error('Expected the armed settle countdown');
  }
  const clock = vi.spyOn(Date, 'now').mockReturnValue(deadlineAt);
  try {
    nextState = await advancePhaseViaAlarm(room);
  } finally {
    clock.mockRestore();
  }
  expect(nextState.phase).toBe('settling');
  return nextState;
}

beforeEach(async () => {
  commandSequence = 0;
  await env.DB.exec(
    'DELETE FROM room_participants; DELETE FROM room_game_starts; DELETE FROM rooms;',
  );
  const storedMedia = await env.GAME_MEDIA.list();
  await Promise.all(storedMedia.objects.map(({ key }) => env.GAME_MEDIA.delete(key)));
});

afterEach(deleteCurrentRoomAlarms);

describe('Pictionary current persisted relay state', () => {
  it('preserves pending uploads, room metadata and exact replayable receipts', async () => {
    const host = await createAnonymousSession();
    const room = await createPictionaryRoom(host.access_token);
    await dispatchCommand(
      room,
      host.access_token,
      {
        type: 'room.seat.take',
        seat: 0,
        profile: { displayName: '房主' },
      },
      null,
    );
    await dispatchCommand(room, host.access_token, { type: 'room.seat.fillBots' }, null);
    let state = await dispatchCommand(
      room,
      host.access_token,
      { type: 'pictionary.game.begin' },
      null,
    );
    state = await markEverySeatReady(room, host.access_token, state);
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      state = await dispatchCommand(
        room,
        host.access_token,
        {
          type: 'pictionary.text.submit',
          text: `prompt-${seat}`,
        },
        seat === 0 ? null : seat,
      );
    }
    state = await advancePhaseViaAlarm(room);
    state = await markEverySeatReady(room, host.access_token, state);
    state = await dispatchCommand(
      room,
      host.access_token,
      { type: 'pictionary.drawing.reserve' },
      null,
    );
    const reservation = requireReservation(state, 0);
    const commandId = `pictionary-media-test:${commandSequence}`;
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(room.roomId));
    await runInDurableObject(stub, async (instance: GameRoomRuntime, durableState) => {
      const sql = durableState.storage.sql;
      const before = sql.exec('SELECT * FROM room_state').one();
      const receipts = sql.exec('SELECT * FROM command_receipts ORDER BY command_id').toArray();
      const outbox = sql.exec('SELECT * FROM effect_outbox ORDER BY id').toArray();
      const identity = { ...room, creationId: 'pictionary-media-bot-control' };
      const snapshot = await instance.getSnapshot(identity);
      expect(snapshot?.state).toEqual(state);
      expect(sql.exec('SELECT * FROM room_state').one()).toEqual(before);
      expect(sql.exec('SELECT * FROM command_receipts ORDER BY command_id').toArray()).toEqual(
        receipts,
      );
      expect(sql.exec('SELECT * FROM effect_outbox ORDER BY id').toArray()).toEqual(outbox);
      const replay = await instance.dispatchUserCommand({
        ...identity,
        commandId,
        actorUserId: state.hostUserId,
        controlledSeat: null,
        command: createPictionaryCommand(state, { type: 'pictionary.drawing.reserve' }, 0),
      });
      expect(replay).toMatchObject({
        kind: 'decided',
        isReplay: true,
        result: { kind: 'committed', snapshot },
      });
      expect(await instance.getSnapshot(identity)).toEqual(snapshot);
    });
    const uploaded = await putDrawing(room, host.access_token, reservation, null);
    expect(uploaded.status).toBe(200);
    const result = parseRoomCommandResult(await uploaded.json(), PICTIONARY_STATE_CODEC);
    if (result.kind !== 'committed') throw new Error(result.reason);
    expect(result.snapshot.state.chains.flatMap((chain) => chain.entries)).toContainEqual(
      expect.objectContaining({ kind: 'drawing', authorSeat: 0, id: reservation.entryId }),
    );
    const retried = await putDrawing(room, host.access_token, reservation, null);
    expect(retried.status).toBe(200);
    expect(parseRoomCommandResult(await retried.json(), PICTIONARY_STATE_CODEC)).toEqual(result);
  });

  it('rejects invalid persisted state without rewriting room data', async () => {
    const host = await createAnonymousSession();
    const room = await createPictionaryRoom(host.access_token);
    await dispatchCommand(room, host.access_token, { type: 'room.seat.fillBots' }, null);
    await dispatchCommand(room, host.access_token, { type: 'pictionary.game.begin' }, null);
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(room.roomId));
    await runInDurableObject(stub, async (_instance: GameRoomRuntime, durableState) => {
      const sql = durableState.storage.sql;
      sql.exec(`UPDATE room_state SET game_state = json_set(game_state, '$.gameType', 'fibking')`);
      const before = sql.exec('SELECT * FROM room_state').one();
      const receipts = sql.exec('SELECT * FROM command_receipts ORDER BY command_id').toArray();
      const roomState = new RoomStateStore(durableState.storage, getWorkerGameModule);
      expect(() => roomState.read()).toThrow('PictionaryState.gameType');
      expect(sql.exec('SELECT * FROM room_state').one()).toEqual(before);
      expect(sql.exec('SELECT * FROM command_receipts ORDER BY command_id').toArray()).toEqual(
        receipts,
      );
    });
  });
});

describe('Pictionary spectator media', () => {
  interface SpectatorMediaSetup {
    readonly host: Awaited<ReturnType<typeof createAnonymousSession>>;
    readonly guest: Awaited<ReturnType<typeof createAnonymousSession>>;
    readonly room: RoomIdentity;
    readonly state: PictionaryState;
    readonly mediaUrl: string;
  }

  async function setupRoomToAnswering(): Promise<SpectatorMediaSetup> {
    const host = await createAnonymousSession();
    const guest = await createAnonymousSession();
    const room = await createPictionaryRoom(host.access_token);
    await dispatchCommand(
      room,
      host.access_token,
      { type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } },
      null,
    );
    await dispatchCommand(room, host.access_token, { type: 'room.seat.fillBots' }, null);
    let state = await dispatchCommand(
      room,
      host.access_token,
      { type: 'pictionary.game.begin' },
      null,
    );
    for (let step = 0; step < 2; step += 1) {
      state = await markEverySeatReady(room, host.access_token, state);
      for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
        state =
          step === 0
            ? await dispatchCommand(
                room,
                host.access_token,
                { type: 'pictionary.text.submit', text: `测试题目 ${seat + 1}` },
                seat === 0 ? null : seat,
              )
            : await commitSeatDrawing(room, host.access_token, seat, seat === 0 ? null : seat);
      }
      state = await advancePhaseViaAlarm(room);
    }
    expect(state).toMatchObject({ phase: 'answering', stepIndex: 2 });
    const entry = state.chains
      .flatMap((chain) => chain.entries)
      .find((entry) => entry.kind === 'drawing');
    if (entry === undefined) throw new Error('Round is missing its test drawing');
    const mediaUrl = `https://test.local/api/games/pictionary/rooms/${room.roomCode}/media/${entry.id}`;
    return { host, guest, room, state, mediaUrl };
  }

  it('stages immutable replay before PNG commit and restricts reads until reveal', async () => {
    const host = await createAnonymousSession();
    const viewer = await createAnonymousSession();
    const room = await createPictionaryRoom(host.access_token);
    await dispatchCommand(
      room,
      host.access_token,
      { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } },
      null,
    );
    await dispatchCommand(room, host.access_token, { type: 'room.seat.fillBots' }, null);
    let state = await dispatchCommand(
      room,
      host.access_token,
      { type: 'pictionary.game.begin' },
      null,
    );
    state = await markEverySeatReady(room, host.access_token, state);
    for (let seat = 0; seat < 4; seat += 1) {
      state = await dispatchCommand(
        room,
        host.access_token,
        { type: 'pictionary.text.submit', text: 'prompt' },
        seat === 0 ? null : seat,
      );
    }
    state = await advancePhaseViaAlarm(room);
    state = await markEverySeatReady(room, host.access_token, state);
    state = await dispatchCommand(
      room,
      host.access_token,
      { type: 'pictionary.drawing.reserve' },
      null,
    );
    const reservation = requireReservation(state, 0);
    const replayUrl = `https://test.local/api/games/pictionary/rooms/${room.roomCode}/submissions/${reservation.submissionId}/replay`;
    const replay = {
      version: 1,
      elements: [
        { id: 'stroke', kind: 'brush', color: '#000000', width: 5, points: [{ x: 0, y: 1 }] },
      ],
    };
    const conflictingReplay = {
      ...replay,
      elements: replay.elements.map((element) => ({ ...element, color: '#ff0000' })),
    };
    const put = (body: unknown) =>
      SELF.fetch(replayUrl, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${host.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    expect((await put({ ...replay, extra: true })).status).toBe(400);
    expect((await put({ version: 1, elements: [] })).status).toBe(400);
    expect((await put({ version: 1, elements: [], padding: 'x'.repeat(1024 * 1024) })).status).toBe(
      413,
    );
    // Hold the first PNG's absent replay read until the other PUT has committed.
    let winner: unknown;
    const barrier = vi.spyOn(env.GAME_MEDIA, 'get').mockImplementationOnce(async (key) => {
      barrier.mockRestore();
      const value = await env.GAME_MEDIA.get(key);
      expect(value).toBeNull();
      expect((await put(replay)).status).toBe(200);
      const response = await putDrawing(room, host.access_token, reservation, null);
      expect(response.status).toBe(200);
      winner = await response.json();
      return value;
    });
    const concurrent = await putDrawing(room, host.access_token, reservation, null);
    expect(winner).toBeDefined();
    expect(concurrent.status).toBe(200);
    expect(await concurrent.json()).toEqual(winner);
    expect((await put(replay)).status).toBe(200);
    expect((await put(conflictingReplay)).status).toBe(409);
    const committed = await putDrawing(room, host.access_token, reservation, null);
    expect(committed.status).toBe(200);
    const result = parseRoomCommandResult(await committed.json(), PICTIONARY_STATE_CODEC);
    if (result.kind !== 'committed') throw new Error('Drawing commit rejected');
    const entry = result.snapshot.state.chains
      .flatMap((chain) => chain.entries)
      .find((candidate) => candidate.id === reservation.entryId);
    if (entry?.kind !== 'drawing') throw new Error('Drawing missing');
    expect(entry.media.replay).toMatchObject({
      durationMs: 2000,
      byteLength: new TextEncoder().encode(JSON.stringify(replay)).byteLength,
    });
    expect((await put(replay)).status).toBe(200);
    expect((await put(conflictingReplay)).status).toBe(409);
    state = await dispatchCommand(
      room,
      host.access_token,
      { type: 'pictionary.drawing.reserve' },
      1,
    );
    const legacyReservation = requireReservation(state, 1);
    const lateReplayUrl = `https://test.local/api/games/pictionary/rooms/${room.roomCode}/submissions/${legacyReservation.submissionId}/replay?controlledSeat=1`;
    const stageLateReplay = () =>
      SELF.fetch(lateReplayUrl, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${host.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(replay),
      });
    const readObject = env.GAME_MEDIA.get.bind(env.GAME_MEDIA);
    let absent = false;
    let staged = false;
    let observed = false;
    let release = false;
    const reverse = vi
      .spyOn(env.GAME_MEDIA, 'get')
      .mockImplementationOnce(async (key) => {
        const value = await readObject(key);
        expect(value).toBeNull();
        absent = true;
        while (!staged) await scheduler.wait(0);
        return value;
      })
      .mockImplementationOnce(async (key) => {
        const value = await readObject(key);
        expect(value).not.toBeNull();
        observed = true;
        while (!release) await scheduler.wait(0);
        return value;
      });
    const upload = () => putDrawing(room, host.access_token, legacyReservation, '1');
    const first = upload();
    const race = async () => {
      await vi.waitFor(() => expect(absent).toBe(true));
      expect((await stageLateReplay()).status).toBe(200);
      const second = upload();
      await vi.waitFor(() => expect(observed).toBe(true));
      staged = true;
      const winning = await first;
      release = true;
      const retry = await second;
      expect(retry.status).toBe(200);
      expect(await retry.json()).toEqual(await winning.clone().json());
      return winning;
    };
    const legacyUpload = await race().finally(() => {
      staged = true;
      release = true;
      reverse.mockRestore();
    });
    expect(legacyUpload.status).toBe(200);
    const legacyUploadResult = parseRoomCommandResult(
      await legacyUpload.json(),
      PICTIONARY_STATE_CODEC,
    );
    if (legacyUploadResult.kind !== 'committed') throw new Error('Drawing commit rejected');
    state = legacyUploadResult.snapshot.state;
    const legacy = state.chains
      .flatMap((chain) => chain.entries)
      .find((item) => item.id === legacyReservation.entryId);
    if (legacy?.kind !== 'drawing') throw new Error('Missing PNG without replay');
    expect(matchingDrawingReplay(state, legacy.id, 1, legacy.media)).toBeNull();
    expect(matchingDrawingReplay(state, legacy.id, 0, legacy.media)).toBeUndefined();
    expect(matchingDrawingReplay(state, 'missing', 1, legacy.media)).toBeUndefined();
    for (const mismatch of [
      { objectKey: entry.media.objectKey },
      { sha256: '0'.repeat(64) },
      { byteLength: legacy.media.byteLength + 1 },
    ]) {
      expect(
        matchingDrawingReplay(state, legacy.id, 1, { ...legacy.media, ...mismatch }),
      ).toBeUndefined();
    }
    const lateReplay = await stageLateReplay();
    expect(lateReplay.status).toBe(409);
    const readUrl = `https://test.local/api/games/pictionary/rooms/${room.roomCode}/media/${entry.id}/replay`;
    const get = () =>
      SELF.fetch(readUrl, { headers: { Authorization: `Bearer ${viewer.access_token}` } });
    expect((await get()).status).toBe(403);
    for (const seat of [2, 3]) {
      state = await commitSeatDrawing(room, host.access_token, seat, seat);
    }
    state = await advancePhaseViaAlarm(room);
    state = await markEverySeatReady(room, host.access_token, state);
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      state = await dispatchCommand(
        room,
        host.access_token,
        { type: 'pictionary.text.submit', text: '续写' },
        seat === 0 ? null : seat,
      );
    }
    state = await advancePhaseViaAlarm(room);
    state = await markEverySeatReady(room, host.access_token, state);
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      state = await commitSeatDrawing(room, host.access_token, seat, seat === 0 ? null : seat);
    }
    state = await advancePhaseViaAlarm(room);
    expect(state.phase).toBe('gallery');
    const read = await get();
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(replay);
  });

  it('rejects removed finish and legacy task commands', async () => {
    const host = await createAnonymousSession();
    const room = await createPictionaryRoom(host.access_token);
    await dispatchCommand(
      room,
      host.access_token,
      { type: 'room.seat.take', seat: 0, profile: { displayName: '原始作者' } },
      null,
    );
    await dispatchCommand(room, host.access_token, { type: 'room.seat.fillBots' }, null);
    let state = await dispatchCommand(
      room,
      host.access_token,
      { type: 'pictionary.game.begin' },
      null,
    );
    const removedCommand = await postJson(
      '/room/command',
      {
        ...room,
        commandId: 'removed-finish',
        controlledSeat: null,
        command: {
          type: 'pictionary.phase.finish',
          roundId: state.roundId,
          phaseRevision: state.phaseRevision,
        },
      },
      host.access_token,
    );
    expect(removedCommand.status).toBe(400);
    state = await markEverySeatReady(room, host.access_token, state);
    const oldProtocol = await postJson(
      '/room/command',
      {
        ...room,
        commandId: 'unscoped',
        controlledSeat: null,
        command: { type: 'pictionary.text.submit', text: 'old' },
      },
      host.access_token,
    );
    expect(oldProtocol.status).toBe(400);
  });

  it('answers 410 for a filed drawing whose stored object has expired', async () => {
    const { host, state, mediaUrl } = await setupRoomToAnswering();
    const entry = state.chains
      .flatMap((chain) => chain.entries)
      .find((candidate) => candidate.kind === 'drawing');
    if (entry === undefined) throw new Error('Round is missing its test drawing');
    const taskSeat = state.seatOrder.find(
      (seat) => getPictionaryTaskForSeat(state, seat)?.previousEntry?.id === entry.id,
    );
    if (taskSeat === undefined) throw new Error('Drawing is not assigned to a current task');
    await env.GAME_MEDIA.delete(entry.media.objectKey);

    const expired = await SELF.fetch(
      `${mediaUrl}${taskSeat === 0 ? '' : `?controlledSeat=${taskSeat}`}`,
      { headers: { Authorization: `Bearer ${host.access_token}` } },
    );
    expect(expired.status).toBe(410);
    expect(await expired.json()).toEqual({ success: false, reason: 'PICTIONARY_MEDIA_EXPIRED' });
  });

  it('rejects unseated viewer media reads before gallery', async () => {
    // Minimal wiring test: verifies the HTTP route calls canReadDrawing and
    // returns 403. Authorization branches are covered by canReadDrawing.test.ts.
    const { guest, mediaUrl } = await setupRoomToAnswering();
    const activeRead = await SELF.fetch(mediaUrl, {
      headers: { Authorization: `Bearer ${guest.access_token}` },
    });
    expect(activeRead.status).toBe(403);
    expect(await activeRead.json()).toEqual({
      success: false,
      reason: 'PICTIONARY_MEDIA_FORBIDDEN',
    });
  });
});

describe('Pictionary controlled bot media', () => {
  it('authorizes host-controlled bot uploads and active-task reads', async () => {
    const host = await createAnonymousSession();
    const guest = await createAnonymousSession();
    const room = await createPictionaryRoom(host.access_token);
    let state = await dispatchCommand(
      room,
      host.access_token,
      { type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } },
      null,
    );
    state = await dispatchCommand(room, host.access_token, { type: 'room.seat.fillBots' }, null);
    state = await dispatchCommand(room, host.access_token, { type: 'pictionary.game.begin' }, null);
    state = await markEverySeatReady(room, host.access_token, state);
    for (let seat = 0; seat < 4; seat += 1) {
      state = await dispatchCommand(
        room,
        host.access_token,
        { type: 'pictionary.text.submit', text: `测试题目 ${seat + 1}` },
        seat === 0 ? null : seat,
      );
    }
    expect(state.phase).toBe('transition');
    state = await advancePhaseViaAlarm(room);
    expect(state).toMatchObject({ phase: 'answering', stepIndex: 1 });
    state = await markEverySeatReady(room, host.access_token, state);

    state = await dispatchCommand(
      room,
      host.access_token,
      { type: 'pictionary.drawing.reserve' },
      1,
    );
    const botReservation = requireReservation(state, 1);

    const forgedUpload = await putDrawing(room, guest.access_token, botReservation, '1');
    expect(forgedUpload.status).toBe(403);
    expect(await forgedUpload.json()).toEqual({ success: false, reason: 'NOT_HOST' });

    const botUpload = await putDrawing(room, host.access_token, botReservation, '1');
    expect(botUpload.status).toBe(200);
    const botUploadResult = parseRoomCommandResult(await botUpload.json(), PICTIONARY_STATE_CODEC);
    if (botUploadResult.kind !== 'committed') {
      throw new Error(`Drawing commit rejected: ${botUploadResult.reason}`);
    }
    state = botUploadResult.snapshot.state;

    const replay = await putDrawing(room, host.access_token, botReservation, '1');
    expect(replay.status).toBe(200);
    expect(parseRoomCommandResult(await replay.json(), PICTIONARY_STATE_CODEC)).toEqual(
      botUploadResult,
    );
    const changedPng = createTestPng();
    changedPng[8] = 1;
    const conflict = await putDrawing(room, host.access_token, botReservation, '1', changedPng);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ success: false, reason: 'PICTIONARY_UPLOAD_CONFLICT' });
    const unauthorizedReplay = await putDrawing(room, guest.access_token, botReservation, '1');
    expect(unauthorizedReplay.status).toBe(403);

    state = await commitSeatDrawing(room, host.access_token, 0, null);
    state = await commitSeatDrawing(room, host.access_token, 2, 2);
    state = await commitSeatDrawing(room, host.access_token, 3, 3);
    expect(state.phase).toBe('transition');
    state = await advancePhaseViaAlarm(room);
    expect(state).toMatchObject({ phase: 'answering', stepIndex: 2 });

    const lateReplay = await putDrawing(room, host.access_token, botReservation, '1');
    expect(lateReplay.status).toBe(200);
    const lateResult = parseRoomCommandResult(await lateReplay.json(), PICTIONARY_STATE_CODEC);
    expect(lateResult).toEqual(botUploadResult);

    const botTask = getPictionaryTaskForSeat(state, 1);
    const previousEntry = botTask?.previousEntry;
    if (previousEntry === null || previousEntry === undefined || previousEntry.kind !== 'drawing') {
      throw new Error('Controlled bot text task is missing its source drawing');
    }
    const forgedRead = await SELF.fetch(
      `https://test.local/api/games/pictionary/rooms/${room.roomCode}/media/${previousEntry.id}?controlledSeat=1`,
      { headers: { Authorization: `Bearer ${guest.access_token}` } },
    );
    expect(forgedRead.status).toBe(403);
    expect(await forgedRead.json()).toEqual({ success: false, reason: 'NOT_HOST' });

    const botRead = await SELF.fetch(
      `https://test.local/api/games/pictionary/rooms/${room.roomCode}/media/${previousEntry.id}?controlledSeat=1`,
      { headers: { Authorization: `Bearer ${host.access_token}` } },
    );
    expect(botRead.status).toBe(200);
    expect(botRead.headers.get('content-type')).toBe('image/png');
    expect((await botRead.arrayBuffer()).byteLength).toBe(24);
  });
});
