import {
  DEFAULT_DRAWBLUFF_CONFIG,
  DRAWBLUFF_STATE_CODEC,
  DRAWBLUFF_VIEW_CODEC,
  DRAWBLUFF_WORD_CHOICE_COUNT,
  type DrawbluffPublicCommand,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import { env, runInDurableObject, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { createAnonymousSession } from '../../../../test/uploadTestSupport';
import { TEST_WORD_CATEGORY } from '../../../../test/wordCategories';
import type { GameRoomRuntime } from '../../../platform/room/GameRoomRuntime';
import type { DispatchRoomResult, DispatchUserRoomCommand } from '../../../platform/room/types';
import { drawbluffWorkerModule } from '../module';

const creationId = 'drawbluff-media-test';
const PLAYER_COUNT = 4;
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

function userCommand(
  room: Room,
  user: Session,
  command: DrawbluffPublicCommand,
  controlledSeat: number | null,
): DispatchUserRoomCommand {
  return {
    ...room,
    creationId,
    commandId: `drawbluff-test-${++sequence}`,
    actorUserId: user.user.id,
    controlledSeat,
    command,
  };
}

async function send(
  room: Room,
  user: Session,
  command: DrawbluffPublicCommand,
  controlledSeat: number | null = null,
) {
  return DRAWBLUFF_VIEW_CODEC.parse(
    success(await stub(room).dispatchUserCommand(userCommand(room, user, command, controlledSeat))),
  );
}

/**
 * Exactly one round of choices for every seat. Each word is a distinct letter so no word is a
 * substring of another and the receipt privacy checks below can match plain text.
 */
async function seedWordInventory() {
  await env.DB.batch(
    Array.from({ length: PLAYER_COUNT * DRAWBLUFF_WORD_CHOICE_COUNT }, (_, index) =>
      env.DB.prepare(
        `INSERT INTO drawbluff_words (id, word, category, status, created_at)
         VALUES (?, ?, ?, 'active', datetime('now'))`,
      ).bind(
        `drawbluff-media-word-${index}`,
        `秘密词${String.fromCharCode(65 + index)}`,
        TEST_WORD_CATEGORY.id,
      ),
    ),
  );
}

/**
 * Begins the game and delivers its word-deal effect through the room alarm. The input lock
 * keeps the runtime's own alarm from claiming the effect, so the real deal runs exactly once,
 * inside this drain, before any later command reaches the room.
 */
async function beginAndDealWords(room: Room, host: Session) {
  await runInDurableObject(stub(room), async (instance: GameRoomRuntime, durableState) => {
    await durableState.blockConcurrencyWhile(async () => {
      success(
        await instance.dispatchUserCommand(
          userCommand(room, host, { type: 'drawbluff.game.begin' }, null),
        ),
      );
      await instance.alarm();
    });
  });
  const snapshot = await stub(room).getSnapshot({ ...room, creationId });
  if (snapshot === null) throw new Error('Drawbluff test room is missing');
  const state = DRAWBLUFF_STATE_CODEC.parse(snapshot.state);
  if (state.match?.stage !== 'wordSelect') {
    throw new Error(`Expected dealt words, room is in ${state.match?.stage ?? 'lobby'}`);
  }
  return { gameSequence: state.gameSequence, wordChoices: state.match.wordChoices };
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
      config: { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers: PLAYER_COUNT },
      creationId,
    }),
  });
  expect(response.status).toBe(200);
  const { room } = await response.json<{ readonly room: Room }>();
  await send(room, host, { type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
  await send(room, player, { type: 'room.seat.take', seat: 1, profile: { displayName: '玩家' } });
  await send(room, host, { type: 'room.seat.fillBots' });
  const { gameSequence, wordChoices } = await beginAndDealWords(room, host);
  const prompts = new Map<number, string>();
  for (const { seat, options } of wordChoices) {
    const word = options[0];
    await send(
      room,
      seat === 1 ? player : host,
      { type: 'drawbluff.word.choose', gameSequence, round: 1, word },
      seat >= 2 ? seat : null,
    );
    prompts.set(seat, word);
  }
  return { room, host, player, gameSequence, prompts };
}

function promptOf(prompts: ReadonlyMap<number, string>, seat: number): string {
  const prompt = prompts.get(seat);
  if (prompt === undefined) throw new Error(`Seat ${seat} chose no prompt`);
  return prompt;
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

async function expectViewerReceipt(
  room: Room,
  viewer: Session,
  submissionId: string,
  response: Response,
) {
  expect(response.status).toBe(200);
  const snapshot = await stub(room).getSnapshot({ ...room, creationId });
  if (snapshot === null) throw new Error('Drawbluff test room is missing');
  const receipt = await response.json();
  expect(receipt).toEqual({
    commandId: `drawbluff-media-commit:${submissionId}`,
    kind: 'committed',
    outcome: { kind: 'success' },
    snapshot: {
      ...snapshot,
      state: projectDrawbluffStateForUser(
        DRAWBLUFF_STATE_CODEC.parse(snapshot.state),
        viewer.user.id,
      ),
    },
  });
  return receipt;
}

beforeEach(async () => {
  sequence = 0;
  await env.DB.exec(
    'DELETE FROM room_participants; DELETE FROM room_game_starts; DELETE FROM rooms; DELETE FROM drawbluff_words;',
  );
  await seedWordInventory();
});
afterEach(deleteCurrentRoomAlarms);

describe('Drawbluff media privacy', () => {
  it('projects upload receipts and keeps unfinished drawings private', async () => {
    const { room, host, player, gameSequence, prompts } = await startRoom();
    const reservation = await reserve(room, player, gameSequence);
    const response = await upload(room, player, reservation.submissionId, 1);
    const receipt = await expectViewerReceipt(room, player, reservation.submissionId, response);
    const serialized = JSON.stringify(receipt);
    expect(serialized).toContain(promptOf(prompts, 1));
    for (const seat of [0, 2, 3]) {
      expect(serialized).not.toContain(promptOf(prompts, seat));
    }
    expect(serialized).not.toContain('objectKey');
    const bot = await reserve(room, host, gameSequence, 2);
    const controlled = await upload(room, host, bot.submissionId, 2, 2);
    await expectViewerReceipt(room, host, bot.submissionId, controlled);
    const replay = await upload(room, player, reservation.submissionId, 1);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(receipt);
    expect((await upload(room, player, reservation.submissionId, 9)).status).toBe(409);
    expect((await read(room, player, reservation.entryId)).status).toBe(200);
    expect((await read(room, host, reservation.entryId)).status).toBe(404);
  });

  it('fails closed on malformed or mismatched module views without losing the committed receipt', async () => {
    const { room, player, gameSequence } = await startRoom();
    const { submissionId } = await reserve(room, player, gameSequence);
    const put = () => upload(room, player, submissionId, 1);
    const delivery = drawbluffWorkerModule.snapshotDelivery;
    if (delivery.kind !== 'perViewer') throw new Error('Expected private Drawbluff views');
    const project = vi.spyOn(delivery, 'projectStateForUser');
    try {
      for (const invalid of [{ match: null }, { roomCode: 'other' }, { hostUserId: 'other' }]) {
        project.mockImplementationOnce((state, userId) => ({
          ...projectDrawbluffStateForUser(state, userId),
          ...invalid,
        }));
        const response = await put();
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ success: false, reason: 'INTERNAL_ERROR' });
      }
    } finally {
      project.mockRestore();
    }
    await expectViewerReceipt(room, player, submissionId, await put());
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
