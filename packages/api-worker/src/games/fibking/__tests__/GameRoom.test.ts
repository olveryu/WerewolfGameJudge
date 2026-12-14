import {
  FIB_STATE_CODEC,
  type FibPublicCommand,
  isBotSeat,
} from '@game-judge/game-engine/games/fibking/public';
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import type { GameRoomRuntime as GameRoom } from '../../../platform/room/GameRoomRuntime';
import type { DispatchRoomResult, InitializeRoomResult } from '../../../platform/room/types';

const ROOM_CODE = '8642';

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM user_event_inbox').run();
  await env.DB.prepare('DELETE FROM fib_word_usages').run();
  await env.DB.prepare('DELETE FROM fib_round_word_selections').run();
  await env.DB.prepare('DELETE FROM word_seen').run();
  await env.DB.prepare('DELETE FROM room_participants').run();
  await env.DB.prepare('DELETE FROM room_game_starts').run();
  await env.DB.prepare('DELETE FROM rooms').run();
  await env.DB.prepare("DELETE FROM users WHERE id = 'fib-host'").run();
  await env.DB.prepare("INSERT INTO users (id) VALUES ('fib-host')").run();
  await env.DB.prepare(
    `INSERT INTO fib_words (
    id, word, core_meaning, usage_note, category, source, status,
    selection_key, created_at, activated_at
  ) VALUES ('integration-word', '射覆', '一种猜测覆盖物下物品的古代游戏。',
    '常在宴饮时进行，参加者通过提示猜测物品。',     'testCategory', 'gemini', 'active', 1,
    '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z')
    ON CONFLICT (id) DO NOTHING`,
  ).run();
  await env.DB.prepare(
    `INSERT INTO fib_word_sequence (word, published_at)
    VALUES ('射覆', '2026-09-01T00:00:00.000Z') ON CONFLICT (word) DO NOTHING`,
  ).run();
});

afterEach(deleteCurrentRoomAlarms);

function getStub(): DurableObjectStub<GameRoom> {
  return env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
}

function roomIdentity(stub: DurableObjectStub<GameRoom>) {
  return { roomCode: ROOM_CODE, roomId: stub.id.toString(), creationId: 'fib-creation-1' };
}

async function ensureDirectory(stub: DurableObjectStub<GameRoom>): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO rooms (
      id, code, game_type, host_user_id, creation_id, config_json, status,
      created_at, updated_at
    ) VALUES (?, ?, 'fibking', 'fib-host', 'fib-creation-1',
      '{"numberOfPlayers":8}', 'active',
      '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  )
    .bind(stub.id.toString(), ROOM_CODE)
    .run();
}

async function initialize(stub: DurableObjectStub<GameRoom>): Promise<InitializeRoomResult> {
  await ensureDirectory(stub);
  return stub.initializeRoom({
    ...roomIdentity(stub),
    gameType: 'fibking',
    hostUserId: 'fib-host',
    config: { numberOfPlayers: 8, includesAdultWords: false },
  });
}

async function dispatch(
  target: Pick<GameRoom, 'dispatchUserCommand'>,
  stub: DurableObjectStub<GameRoom>,
  commandId: string,
  command: FibPublicCommand,
): Promise<DispatchRoomResult> {
  return target.dispatchUserCommand({
    ...roomIdentity(stub),
    commandId,
    actorUserId: 'fib-host',
    controlledSeat: null,
    command,
  });
}

function requireCommitted(result: DispatchRoomResult) {
  if (result.kind !== 'decided') throw new Error(result.reason);
  if (result.result.kind !== 'committed') throw new Error(result.result.reason);
  return {
    ...result.result,
    snapshot: {
      ...result.result.snapshot,
      state: FIB_STATE_CODEC.parse(result.result.snapshot.state),
    },
  };
}

describe('FibKing generic GameRoom integration', () => {
  it('ends preparation immediately when no new question remains', async () => {
    await env.DB.prepare('DELETE FROM fib_word_sequence').run();
    const stub = getStub();
    await initialize(stub);
    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      requireCommitted(
        await dispatch(instance, stub, 'empty-fill', { type: 'room.seat.fillBots' }),
      );
      requireCommitted(
        await dispatch(instance, stub, 'empty-start', { type: 'fibking.roles.assign' }),
      );
      await state.storage.deleteAlarm();
      await instance.alarm();
      expect(state.storage.sql.exec('SELECT COUNT(*) AS count FROM effect_outbox').one()).toEqual({
        count: 0,
      });
    });
    const snapshot = await stub.getSnapshot(roomIdentity(stub));
    if (snapshot === null) throw new Error('Expected authoritative room snapshot');
    expect(FIB_STATE_CODEC.parse(snapshot.state)).toMatchObject({
      phase: 'preparationFailed',
      preparationFailure: { failureCode: 'inventoryExhausted' },
    });
  });
  it('creates sparse authoritative state through the registered Worker module', async () => {
    const stub = getStub();
    const result = await initialize(stub);
    if (!result.success) throw new Error(result.reason);
    const state = FIB_STATE_CODEC.parse(result.snapshot.state);

    expect(state).toMatchObject({
      gameType: 'fibking',
      phase: 'lobby',
      config: { numberOfPlayers: 8, includesAdultWords: false },
      roster: {},
    });
    expect(result.snapshot.revision).toBe(1);
  });

  it('persists a single bot kick without removing the other bots', async () => {
    const stub = getStub();
    await initialize(stub);

    const filled = requireCommitted(
      await dispatch(stub, stub, 'fib-fill-bots-for-kick', { type: 'room.seat.fillBots' }),
    );
    expect(isBotSeat(filled.snapshot.state.roster, 4)).toBe(true);
    expect(isBotSeat(filled.snapshot.state.roster, 5)).toBe(true);

    const kicked = requireCommitted(
      await dispatch(stub, stub, 'fib-kick-bot-4', { type: 'room.seat.kick', seat: 4 }),
    );
    expect(kicked.snapshot.state.roster[4]).toBeUndefined();
    expect(isBotSeat(kicked.snapshot.state.roster, 4)).toBe(false);
    expect(isBotSeat(kicked.snapshot.state.roster, 5)).toBe(true);

    const refilled = requireCommitted(
      await dispatch(stub, stub, 'fib-refill-bot-4', { type: 'room.seat.fillBots' }),
    );
    expect(isBotSeat(refilled.snapshot.state.roster, 4)).toBe(true);
  });

  it('recovers an interrupted word effect and completes the round through generic alarm dispatch', async () => {
    const stub = getStub();
    await initialize(stub);

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      requireCommitted(
        await dispatch(instance, stub, 'fib-seat-host', {
          type: 'room.seat.take',
          seat: 0,
          profile: { displayName: '房主' },
        }),
      );
      requireCommitted(
        await dispatch(instance, stub, 'fib-fill-bots', { type: 'room.seat.fillBots' }),
      );
      const preparing = requireCommitted(
        await dispatch(instance, stub, 'fib-start-round', { type: 'fibking.roles.assign' }),
      );
      expect(preparing.snapshot.state.phase).toBe('preparing');
      expect(Object.keys(preparing.snapshot.state.roster)).toEqual([
        '0',
        '1',
        '2',
        '3',
        '4',
        '5',
        '6',
        '7',
      ]);

      const wordEffect = state.storage.sql
        .exec<{ id: string; effect_type: string; business_key: string; status: string }>(
          `SELECT id, effect_type, business_key, status
          FROM effect_outbox WHERE effect_type = 'fibking.word.select'`,
        )
        .one();
      expect(wordEffect).toMatchObject({
        effect_type: 'fibking.word.select',
        business_key: 'fib-round:fib-start-round',
        status: 'pending',
      });

      state.storage.sql.exec(
        `UPDATE effect_outbox
        SET attempt_count = 1, available_at = 0
        WHERE id = ?`,
        wordEffect.id,
      );
      await state.storage.deleteAlarm();
    });

    await runInDurableObject(stub, async (instance: GameRoom, state) => {
      await instance.alarm();
      expect(state.storage.sql.exec('SELECT COUNT(*) AS count FROM effect_outbox').one()).toEqual({
        count: 0,
      });
    });

    const snapshot = await stub.getSnapshot(roomIdentity(stub));
    if (snapshot === null) throw new Error('Expected Fib snapshot after alarm recovery');
    const viewing = FIB_STATE_CODEC.parse(snapshot.state);
    expect(viewing.phase).toBe('viewing');
    if (viewing.phase !== 'viewing') throw new Error('Expected viewing Fib state');
    expect(viewing.round.source).toBe('gemini');
    expect(viewing.round.roles.guesserSeat).not.toBe(viewing.round.roles.honestSeat);
    expect(viewing.usedWords).toEqual([viewing.round.word]);
    expect(Object.keys(viewing.roster)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
    // The host confirms, marks the bot seats, then begins play.
    requireCommitted(
      await dispatch(stub, stub, 'fib-confirm-role-view', {
        type: 'fibking.role.viewed',
        roundId: viewing.round.roundId,
      }),
    );
    requireCommitted(
      await dispatch(stub, stub, 'fib-mark-bots-viewed', {
        type: 'fibking.bots.markAllBotsViewed',
      }),
    );
    requireCommitted(
      await dispatch(stub, stub, 'fib-begin-round', {
        type: 'fibking.game.begin',
      }),
    );
    const startedSnapshot = await stub.getSnapshot(roomIdentity(stub));
    if (startedSnapshot === null) throw new Error('Expected Fib snapshot after viewing confirm');
    const ongoing = FIB_STATE_CODEC.parse(startedSnapshot.state);
    expect(ongoing.phase).toBe('ongoing');
    if (ongoing.phase !== 'ongoing') throw new Error('Expected ongoing Fib state');

    const starts = await env.DB.prepare(
      'SELECT COUNT(*) AS count FROM room_game_starts WHERE room_id = ?',
    )
      .bind(stub.id.toString())
      .first();
    expect(starts).toEqual({ count: 1 });
    const selection = await env.DB.prepare(
      `SELECT round_id, word, core_meaning, usage_note, source, selection_tier
       FROM fib_round_word_selections WHERE room_id = ?`,
    )
      .bind(stub.id.toString())
      .first();
    expect(selection).toEqual({
      round_id: ongoing.round.roundId,
      word: ongoing.round.word,
      core_meaning: ongoing.round.definition.coreMeaning,
      usage_note: ongoing.round.definition.usageNote,
      source: ongoing.round.source,
      selection_tier: 'any_unseen',
    });
    expect(
      await env.DB.prepare(
        `SELECT round_id, word, source, participant_count
         FROM fib_word_usages WHERE room_creation_id = 'fib-creation-1'`,
      ).first(),
    ).toEqual({
      round_id: ongoing.round.roundId,
      word: ongoing.round.word,
      source: ongoing.round.source,
      participant_count: 1,
    });
    expect(
      await env.DB.prepare(
        `SELECT seen.user_id, word.word FROM word_seen AS seen
         INNER JOIN fib_word_sequence AS sequence
           ON instr(seen.seen, ',' || sequence.id || ',') > 0
         INNER JOIN fib_words AS word ON word.word = sequence.word
         WHERE seen.user_id = 'fib-host' AND seen.pool = 'fibking'`,
      ).first(),
    ).toEqual({
      user_id: 'fib-host',
      word: ongoing.round.word,
    });
  });
});
