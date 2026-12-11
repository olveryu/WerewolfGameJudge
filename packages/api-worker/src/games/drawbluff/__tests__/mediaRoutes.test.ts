import {
  DEFAULT_DRAWBLUFF_CONFIG,
  DRAWBLUFF_STATE_CODEC,
  DRAWBLUFF_VIEW_CODEC,
  type DrawbluffInternalCommand,
  type DrawbluffPublicCommand,
} from '@game-judge/game-engine/games/drawbluff/public';
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { createAnonymousSession } from '../../../../test/uploadTestSupport';
import type { DispatchRoomResult } from '../../../platform/room/types';

const creationId = 'drawbluff-media-test';
type Room = { readonly roomCode: string; readonly roomId: string };
type Session = Awaited<ReturnType<typeof createAnonymousSession>>;
let sequence = 0;

function stub(room: Room) {
  return env.GAME_ROOM.get(env.GAME_ROOM.idFromString(room.roomId));
}

function success(result: DispatchRoomResult) {
  if (result.kind !== 'decided') throw new Error(result.reason);
  if (result.result.kind !== 'committed') throw new Error(result.result.reason);
  if (result.result.outcome.kind !== 'success') throw new Error(result.result.outcome.reason);
  return result.result.snapshot.state;
}

async function send(
  room: Room,
  user: Session,
  command: DrawbluffPublicCommand,
  controlledSeat: number | null = null,
) {
  return DRAWBLUFF_VIEW_CODEC.parse(
    success(
      await stub(room).dispatchUserCommand({
        ...room,
        creationId,
        commandId: `drawbluff-test-${++sequence}`,
        actorUserId: user.user.id,
        controlledSeat,
        command,
      }),
    ),
  );
}

async function sendInternal(room: Room, command: DrawbluffInternalCommand) {
  return DRAWBLUFF_STATE_CODEC.parse(
    success(
      await stub(room).dispatchInternalCommand({
        ...room,
        creationId,
        commandId: `drawbluff-test-${++sequence}`,
        systemActorId: 'drawbluff-test',
        command,
      }),
    ),
  );
}

function png(marker: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(25);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  bytes.set([73, 72, 68, 82], 12);
  const dimensions = new DataView(bytes.buffer);
  dimensions.setUint32(16, 1024);
  dimensions.setUint32(20, 768);
  bytes[24] = marker;
  return bytes;
}

async function startRoom() {
  const host = await createAnonymousSession();
  const player = await createAnonymousSession();
  const response = await SELF.fetch('https://test.local/room/create', {
    method: 'POST',
    headers: { Authorization: `Bearer ${host.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      gameType: 'drawbluff',
      config: { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers: 4 },
      creationId,
    }),
  });
  expect(response.status).toBe(200);
  const { room } = await response.json<{ readonly room: Room }>();
  await send(room, host, { type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
  await send(room, player, { type: 'room.seat.take', seat: 1, profile: { displayName: '玩家' } });
  await send(room, host, { type: 'room.seat.fillBots' });
  const started = await send(room, host, { type: 'drawbluff.game.begin' });
  await sendInternal(room, {
    type: 'drawbluff.words.dealt',
    gameSequence: started.gameSequence,
    round: 1,
    prompts: ['秘密零', '秘密一', '秘密二', '秘密三'].flatMap((word) => [
      word,
      `${word}备选一`,
      `${word}备选二`,
    ]),
  });
  for (const [seat, word] of ['秘密零', '秘密一', '秘密二', '秘密三'].entries()) {
    await send(
      room,
      seat === 1 ? player : host,
      { type: 'drawbluff.word.choose', gameSequence: started.gameSequence, round: 1, word },
      seat >= 2 ? seat : null,
    );
  }
  return { room, host, player, gameSequence: started.gameSequence };
}

async function reserve(
  room: Room,
  user: Session,
  gameSequence: number,
  seat: number | null = null,
) {
  const view = await send(
    room,
    user,
    { type: 'drawbluff.drawing.reserve', gameSequence, round: 1 },
    seat,
  );
  const artistSeat = seat ?? (user.user.id === view.hostUserId ? 0 : 1);
  const reservation = view.match?.privatePictures.find(
    (picture) => picture.artistSeat === artistSeat,
  )?.reservation;
  if (reservation == null) throw new Error('Missing drawing reservation');
  return reservation;
}

function upload(
  room: Room,
  user: Session,
  submissionId: string,
  marker: number,
  seat: number | null = null,
) {
  const query = seat === null ? '' : `?controlledSeat=${seat}`;
  return SELF.fetch(
    `https://test.local/api/games/drawbluff/rooms/${room.roomCode}/submissions/${encodeURIComponent(submissionId)}${query}`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${user.access_token}`, 'Content-Type': 'image/png' },
      body: png(marker),
    },
  );
}

function read(room: Room, user: Session, entryId: string) {
  return SELF.fetch(
    `https://test.local/api/games/drawbluff/rooms/${room.roomCode}/media/${encodeURIComponent(entryId)}`,
    {
      headers: { Authorization: `Bearer ${user.access_token}` },
    },
  );
}

beforeEach(async () => {
  sequence = 0;
  await env.DB.exec(
    'DELETE FROM room_participants; DELETE FROM room_game_starts; DELETE FROM rooms;',
  );
});
afterEach(deleteCurrentRoomAlarms);

describe('Drawbluff media privacy', () => {
  it('projects upload receipts and keeps unfinished drawings private', async () => {
    const { room, host, player, gameSequence } = await startRoom();
    const reservation = await reserve(room, player, gameSequence);
    const response = await upload(room, player, reservation.submissionId, 1);
    expect(response.status).toBe(200);
    const receipt = await response.json();
    const serialized = JSON.stringify(receipt);
    expect(serialized).toContain('秘密一');
    expect(serialized).not.toContain('秘密零');
    expect(serialized).not.toContain('秘密二');
    expect(serialized).not.toContain('objectKey');
    expect((await upload(room, player, reservation.submissionId, 1)).status).toBe(200);
    expect((await upload(room, player, reservation.submissionId, 9)).status).toBe(409);
    expect((await read(room, player, reservation.entryId)).status).toBe(200);
    expect((await read(room, host, reservation.entryId)).status).toBe(404);
  });

  it('rejects superseded reservations and serves only the current picture after all uploads', async () => {
    const { room, host, player, gameSequence } = await startRoom();
    const old = await reserve(room, host, gameSequence);
    const current = await reserve(room, host, gameSequence);
    expect((await upload(room, host, old.submissionId, 0)).status).toBe(409);
    expect((await upload(room, host, current.submissionId, 0)).status).toBe(200);
    const second = await reserve(room, player, gameSequence);
    expect((await upload(room, player, second.submissionId, 1)).status).toBe(200);
    for (const seat of [2, 3]) {
      const bot = await reserve(room, host, gameSequence, seat);
      expect((await upload(room, host, bot.submissionId, seat, seat)).status).toBe(200);
    }
    expect((await upload(room, host, current.submissionId, 0)).status).toBe(200);
    expect((await read(room, player, current.entryId)).status).toBe(200);
    expect((await read(room, player, second.entryId)).status).toBe(404);
  });
});
