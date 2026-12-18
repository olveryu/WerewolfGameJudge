import {
  DEFAULT_DRAWBLUFF_CONFIG,
  DRAWBLUFF_STATE_CODEC,
  DRAWBLUFF_VIEW_CODEC,
  DRAWBLUFF_WORD_CHOICE_COUNT,
  type DrawbluffPublicCommand,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import { env, runInDurableObject, SELF } from 'cloudflare:test';
import { PNG } from 'pngjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { openRoomViewer } from '../../../../test/roomViewer';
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
  const image = new PNG({ width: 1024, height: 768 });
  image.data.fill(255);
  image.data[image.data.length - 4] = marker;
  return new Uint8Array(PNG.sync.write(image, { filterType: 0 }));
}

async function dealRoom() {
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
  return { room, host, player, gameSequence, wordChoices };
}

async function startRoom() {
  const { room, host, player, gameSequence, wordChoices } = await dealRoom();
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
  await finishDrawing(room, host, player, gameSequence);
  return { room, host, player, gameSequence, prompts };
}

/**
 * Every artist marks done (「完成编辑」): that arms the 5 s settle countdown, and only its parked
 * settle, drained here at the deadline, opens the upload (collecting) stage.
 */
async function finishDrawing(room: Room, host: Session, player: Session, gameSequence: number) {
  let view = await send(room, host, {
    type: 'drawbluff.drawing.ready.set',
    gameSequence,
    round: 1,
    isReady: true,
  });
  view = await send(room, player, {
    type: 'drawbluff.drawing.ready.set',
    gameSequence,
    round: 1,
    isReady: true,
  });
  for (let seat = 2; seat < PLAYER_COUNT; seat += 1)
    view = await send(
      room,
      host,
      { type: 'drawbluff.drawing.ready.set', gameSequence, round: 1, isReady: true },
      seat,
    );
  const deadlineAt = view.match?.deadlineAt;
  if (view.match?.stage !== 'drawing' || deadlineAt == null)
    throw new Error('Expected the armed drawing countdown');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(deadlineAt);
  try {
    await runInDurableObject(stub(room), async (instance: GameRoomRuntime) => {
      await instance.alarm();
    });
  } finally {
    clock.mockRestore();
  }
  const snapshot = await stub(room).getSnapshot({ ...room, creationId });
  if (snapshot === null) throw new Error('Drawbluff test room is missing');
  if (DRAWBLUFF_STATE_CODEC.parse(snapshot.state).match?.stage !== 'collecting')
    throw new Error('Expected the drawings to be collecting');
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
  it('applies only the first delivered durable choice across tabs, stages and games', async () => {
    const { room, host, player, gameSequence, wordChoices } = await dealRoom();
    const choices = wordChoices.find((entry) => entry.seat === 1);
    if (!choices) throw new Error('Missing choices');
    const choose = (word: string) =>
      ({ type: 'drawbluff.word.choose', gameSequence, round: 1, word }) as const;
    const input = (commandId: string, word: string) => ({
      ...userCommand(room, player, choose(word), null),
      commandId,
    });
    const earlier = input('z', choices.options[0]);
    const winner = input('a', choices.options[1]);
    const delayed = input('b', choices.options[1]);
    await runInDurableObject(stub(room), async (instance: GameRoomRuntime, ctx) => {
      await ctx.blockConcurrencyWhile(async () => {
        const snapshot = () => instance.getSnapshot({ ...room, creationId });
        const before = await snapshot();
        const accepted = await instance.dispatchUserCommand(winner);
        success(accepted);
        const selected = await snapshot();
        if (!before || !selected) throw new Error('Missing authority');
        expect(selected.revision).toBe(before.revision + 1);
        const state = DRAWBLUFF_STATE_CODEC.parse(selected.state);
        expect(state.match?.wordChoices.find((entry) => entry.seat === 1)?.selected).toBe(
          choices.options[1],
        );
        const reject = async (command: DispatchUserRoomCommand, reason: string) => {
          expect(await instance.dispatchUserCommand(command)).toMatchObject({
            kind: 'decided',
            result: { kind: 'rejected', reason },
          });
        };
        await reject(earlier, 'drawbluff_already_submitted');
        await reject(delayed, 'drawbluff_already_submitted');
        expect(await snapshot()).toEqual(selected);
        for (const { seat, options } of wordChoices) {
          if (seat !== 1)
            success(
              await instance.dispatchUserCommand(
                userCommand(room, host, choose(options[0]), seat === 0 ? null : seat),
              ),
            );
        }
        const drawing = await snapshot();
        expect(drawing?.state).toMatchObject({ match: { stage: 'drawing' } });
        await reject({ ...delayed, commandId: 'late-stage' }, 'drawbluff_phase_invalid');
        expect(await snapshot()).toEqual(drawing);
        success(
          await instance.dispatchUserCommand(
            userCommand(
              room,
              host,
              { type: 'drawbluff.game.restart', gameSequence, wasEnded: false },
              null,
            ),
          ),
        );
        success(
          await instance.dispatchUserCommand(
            userCommand(room, host, { type: 'drawbluff.game.begin' }, null),
          ),
        );
        const next = await snapshot();
        expect(next?.state).toMatchObject({ gameSequence: gameSequence + 1 });
        await reject({ ...delayed, commandId: 'late-game' }, 'drawbluff_stale');
        expect(await instance.dispatchUserCommand(winner)).toEqual({ ...accepted, isReplay: true });
        expect(await snapshot()).toEqual(next);
        expect(
          ctx.storage.sql
            .exec(
              `SELECT origin_command_id, effect_type FROM effect_outbox WHERE origin_command_id IN ('a','b','z','late-stage','late-game')`,
            )
            .toArray(),
        ).toEqual([{ origin_command_id: 'a', effect_type: 'drawbluff.word.recordSeen' }]);
      });
    });
  });

  it('delivers the same private drawing by sync, update, WS decision and HTTP upload', async () => {
    const { room, host, player, gameSequence, prompts } = await startRoom();
    const viewer = await openRoomViewer(room, player.access_token, DRAWBLUFF_VIEW_CODEC);
    const other = await openRoomViewer(room, host.access_token, DRAWBLUFF_VIEW_CODEC);
    try {
      const command = { type: 'drawbluff.drawing.reserve', gameSequence, round: 1 };
      viewer.send('reserve', command);
      const reserved = await viewer.update();
      const receipt = await viewer.receipt('reserve');
      expect(receipt).toMatchObject({ kind: 'committed', outcome: { kind: 'success' } });
      if (receipt.kind !== 'committed') throw new Error(receipt.reason);
      expect(receipt.snapshot).toEqual(reserved);
      expect(await viewer.sync()).toEqual(reserved);
      const hostView = await other.update();
      expect(hostView.revision).toBe(reserved.revision);
      expect(await other.sync()).toEqual(hostView);
      expect(JSON.stringify(hostView)).toContain(promptOf(prompts, 0));
      expect(JSON.stringify(hostView)).not.toContain(promptOf(prompts, 1));
      expect(JSON.stringify(reserved)).toContain(promptOf(prompts, 1));
      expect(JSON.stringify(reserved)).not.toContain(promptOf(prompts, 0));
      const reservation = reserved.state.match?.privatePictures.find(
        (p) => p.artistSeat === 1,
      )?.reservation;
      if (!reservation) throw new Error('Expected own drawing reservation');
      const response = await upload(room, player, reservation.submissionId, 1);
      expect(response.status).toBe(200);
      const updated = await viewer.update();
      expect(updated.revision).toBe(reserved.revision + 1);
      expect(await response.json()).toEqual({
        commandId: `drawbluff-media-commit:${reservation.submissionId}`,
        kind: 'committed',
        outcome: { kind: 'success' },
        snapshot: updated,
      });
      expect(await viewer.sync()).toEqual(updated);
      viewer.send('reserve', command);
      expect(await viewer.receipt('reserve')).toEqual(receipt);
      expect(await viewer.sync()).toEqual(updated);
    } finally {
      viewer.close();
      other.close();
    }
  });

  it('projects upload receipts and keeps unfinished drawings private', async () => {
    const { room, host, player, gameSequence, prompts } = await startRoom();
    const reservation = await reserve(room, player, gameSequence);
    const blank = await upload(room, player, reservation.submissionId, 255);
    expect(blank.status).toBe(400);
    expect(await blank.text()).toContain('不能提交空白画作');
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
