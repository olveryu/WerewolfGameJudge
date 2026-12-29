import {
  DEFAULT_DRAWBLUFF_CONFIG,
  DRAWBLUFF_STATE_CODEC,
  DRAWBLUFF_WORD_CHOICE_COUNT,
  type DrawbluffPublicCommand,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import { parseRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { env, runInDurableObject, SELF } from 'cloudflare:test';
import { PNG } from 'pngjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { openRoomViewer } from '../../../../test/roomViewer';
import { createAnonymousSession } from '../../../../test/uploadTestSupport';
import { TEST_WORD_CATEGORY } from '../../../../test/wordCategories';
import type { GameRoomRuntime } from '../../../platform/room/GameRoomRuntime';
import type { DispatchRoomResult, DispatchUserRoomCommand } from '../../../platform/room/types';
import { drawbluffEffectSchema } from '../effects';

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
  return DRAWBLUFF_STATE_CODEC.parse(
    success(await stub(room).dispatchUserCommand(userCommand(room, user, command, controlledSeat))),
  );
}

/**
 * Exactly one round of choices for every seat. Each word is a distinct letter so no word is a
 * substring of another and the projected view checks below can match plain text.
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
  const state = await send(
    room,
    user,
    { type: 'drawbluff.drawing.reserve', gameSequence, round: 1 },
    seat,
  );
  const view = projectDrawbluffStateForUser(state, user.user.id);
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

async function expectSharedReceipt(room: Room, submissionId: string, response: Response) {
  expect(response.status).toBe(200);
  const snapshot = await stub(room).getSnapshot({ ...room, creationId });
  if (snapshot === null) throw new Error('Drawbluff test room is missing');
  const receipt = parseRoomCommandResult(await response.json(), DRAWBLUFF_STATE_CODEC);
  if (receipt.kind !== 'committed') throw new Error(receipt.reason);
  expect(receipt).toEqual({
    commandId: `drawbluff-media-commit:${submissionId}`,
    kind: 'committed',
    outcome: { kind: 'success' },
    snapshot,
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

  it('shares the full deal by sync, update, WS decision and HTTP upload', async () => {
    const { room, host, player, gameSequence, prompts } = await startRoom();
    const viewer = await openRoomViewer(room, player.access_token, DRAWBLUFF_STATE_CODEC);
    const other = await openRoomViewer(room, host.access_token, DRAWBLUFF_STATE_CODEC);
    try {
      const command = { type: 'drawbluff.drawing.reserve', gameSequence, round: 1 };
      viewer.send('reserve', command);
      const reserved = await viewer.update();
      const receipt = await viewer.receipt('reserve');
      expect(receipt).toMatchObject({ kind: 'committed', outcome: { kind: 'success' } });
      if (receipt.kind !== 'committed') throw new Error(receipt.reason);
      expect(receipt.snapshot).toEqual(reserved);
      expect(await viewer.sync()).toEqual(reserved);
      expect(await other.update()).toEqual(reserved);
      expect(await other.sync()).toEqual(reserved);
      expect(reserved).toEqual(await stub(room).getSnapshot({ ...room, creationId }));
      const hostView = projectDrawbluffStateForUser(reserved.state, host.user.id);
      const playerView = projectDrawbluffStateForUser(reserved.state, player.user.id);
      expect(JSON.stringify(hostView)).toContain(promptOf(prompts, 0));
      expect(JSON.stringify(hostView)).not.toContain(promptOf(prompts, 1));
      expect(JSON.stringify(playerView)).toContain(promptOf(prompts, 1));
      expect(JSON.stringify(playerView)).not.toContain(promptOf(prompts, 0));
      const reservation = playerView.match?.privatePictures.find(
        (p) => p.artistSeat === 1,
      )?.reservation;
      if (!reservation) throw new Error('Expected own drawing reservation');
      const response = await upload(room, player, reservation.submissionId, 1);
      expect(response.status).toBe(200);
      const updated = await viewer.update();
      expect(await other.update()).toEqual(updated);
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

  it('returns full upload receipts but restricts reads of unfinished drawings', async () => {
    const { room, host, player, gameSequence, prompts } = await startRoom();
    const reservation = await reserve(room, player, gameSequence);
    const base = `https://test.local/api/games/drawbluff/rooms/${room.roomCode}`;
    const stage = (color: string) =>
      SELF.fetch(`${base}/submissions/${reservation.submissionId}/replay`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${player.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          version: 1,
          elements: [{ id: 'dot', kind: 'brush', color, width: 5, points: [{ x: 0, y: 0 }] }],
        }),
      });
    expect((await stage('#112233')).status).toBe(200);
    expect((await stage('#112233')).status).toBe(200);
    expect((await stage('#112244')).status).toBe(409);
    const blank = await upload(room, player, reservation.submissionId, 255);
    expect(blank.status).toBe(400);
    expect(await blank.text()).toContain('不能提交空白画作');
    const response = await upload(room, player, reservation.submissionId, 1);
    const receipt = await expectSharedReceipt(room, reservation.submissionId, response);
    const serialized = JSON.stringify(
      projectDrawbluffStateForUser(receipt.snapshot.state, player.user.id),
    );
    expect(serialized).toContain(promptOf(prompts, 1));
    expect(serialized).toContain('"hasReplay":true');
    expect(
      (
        await SELF.fetch(`${base}/media/${reservation.entryId}/replay`, {
          headers: { Authorization: `Bearer ${player.access_token}` },
        })
      ).status,
    ).toBe(403);
    for (const seat of [0, 2, 3]) {
      expect(serialized).not.toContain(promptOf(prompts, seat));
    }
    expect(serialized).not.toContain('objectKey');
    const bot = await reserve(room, host, gameSequence, 2);
    const controlled = await upload(room, host, bot.submissionId, 2, 2);
    await expectSharedReceipt(room, bot.submissionId, controlled);
    const replay = await upload(room, player, reservation.submissionId, 1);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(receipt);
    expect((await upload(room, player, reservation.submissionId, 9)).status).toBe(409);
    expect((await read(room, player, reservation.entryId)).status).toBe(200);
    expect((await read(room, host, reservation.entryId)).status).toBe(404);
  });

  it('does not authorize uploading for another player with a shared reservation id', async () => {
    const { room, host, player, gameSequence } = await startRoom();
    const { submissionId } = await reserve(room, player, gameSequence);
    expect((await upload(room, host, submissionId, 2)).status).toBe(409);
    expect((await upload(room, host, submissionId, 2, 1)).status).toBe(403);
    expect((await upload(room, player, submissionId, 2, 2)).status).toBe(403);
    await expectSharedReceipt(room, submissionId, await upload(room, player, submissionId, 1));
  });

  it('keeps the confirmed artwork until replacement, then settles offline on the first deadline', async () => {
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
    expect((await read(room, player, current.entryId)).status).toBe(404);
    const replacement = await reserve(room, host, gameSequence);
    expect((await upload(room, host, replacement.submissionId, 255)).status).toBe(400);
    expect((await read(room, host, current.entryId)).status).toBe(200);
    expect((await upload(room, host, replacement.submissionId, 4)).status).toBe(200);
    expect((await read(room, host, current.entryId)).status).toBe(404);
    await runInDurableObject(stub(room), async (instance: GameRoomRuntime, ctx) => {
      await ctx.blockConcurrencyWhile(async () => {
        const sql = ctx.storage.sql;
        const { game_state } = sql
          .exec<{ game_state: string }>('SELECT game_state FROM room_state WHERE id = 1')
          .one();
        const state = DRAWBLUFF_STATE_CODEC.parse(JSON.parse(game_state));
        const { payload_json, available_at } = sql
          .exec<{ payload_json: string; available_at: number }>(
            `SELECT payload_json, available_at FROM effect_outbox WHERE effect_type = 'drawbluff.settle.due'`,
          )
          .one();
        const due = drawbluffEffectSchema.parse(JSON.parse(payload_json));
        if (due.type !== 'drawbluff.settle.due') throw new Error('Missing settlement effect');
        expect(state.match).toMatchObject({ stage: 'drawing', deadlineAt: available_at });
        expect(due.payload).toMatchObject({ phase: 'drawing', deadlineAt: available_at });
        const deadlineAt = Date.now() - 1000;
        sql.exec(
          'UPDATE room_state SET game_state = ? WHERE id = 1',
          JSON.stringify({ ...state, match: { ...state.match, deadlineAt } }),
        );
        sql.exec(
          `UPDATE effect_outbox SET available_at = ?, payload_json = ? WHERE effect_type = 'drawbluff.settle.due'`,
          deadlineAt,
          JSON.stringify({ ...due, payload: { ...due.payload, deadlineAt } }),
        );
        await ctx.storage.setAlarm(deadlineAt);
        await instance.alarm();
      });
    });
    expect((await read(room, player, replacement.entryId)).status).toBe(200);
    expect((await read(room, player, second.entryId)).status).toBe(404);
    expect(
      await env.GAME_MEDIA.head(
        `drawbluff/${creationId}/game-${gameSequence}/round-1/seat-0/${current.submissionId}.png`,
      ),
    ).toBeNull();
  });
});
