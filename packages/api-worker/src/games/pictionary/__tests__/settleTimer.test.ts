/**
 * Pictionary scheduled settlement, end to end through the real
 * Durable Object: answering is untimed, and every seat marking its
 * task done arms the 5 s settle countdown, which parks a
 * `pictionary.settle.due` row in the effect outbox with
 * `available_at` at the deadline and the room alarm set to it;
 * when the alarm fires, the effect settles the phase through the
 * internal system command — no client needs to submit an expire.
 * A delivery whose pinned arming is gone is a no-op.
 */

import {
  createPictionaryCommand,
  getPictionaryTaskForSeat,
  PICTIONARY_STATE_CODEC,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import { checkSettleArming } from '../../../../test/settleArming';
import * as roomAlarm from '../../../platform/commands/roomAlarm';
import * as effectIds from '../../../platform/gameModules/effectCommandId';
import type { GameRoomRuntime as GameRoom } from '../../../platform/room/GameRoomRuntime';
import * as directory from '../../../platform/room/roomDirectory';
import type { DispatchRoomResult, InitializeRoomResult } from '../../../platform/room/types';
import { pictionaryEffectSchema, pictionaryInternalCommandSchema } from '../schemas';

const ROOM_CODE = '2468';
const HOST = 'pict-host';
const CONFIG = {
  numberOfPlayers: 4,
  transitionDurationSeconds: 5,
  galleryItemDurationSeconds: 5,
} as const;
const seatUser = (seat: number) => (seat === 0 ? HOST : `u${seat}`);

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM user_event_inbox').run();
  await env.DB.prepare('DELETE FROM room_participants').run();
  await env.DB.prepare('DELETE FROM room_game_starts').run();
  await env.DB.prepare('DELETE FROM rooms').run();
  await env.DB.prepare("DELETE FROM users WHERE id IN ('pict-host', 'u1', 'u2', 'u3')").run();
  await env.DB.prepare("INSERT INTO users (id) VALUES ('pict-host'), ('u1'), ('u2'), ('u3')").run();
});

afterEach(deleteCurrentRoomAlarms);

function getStub(): DurableObjectStub<GameRoom> {
  return env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
}

function roomIdentity(stub: DurableObjectStub<GameRoom>) {
  return { roomCode: ROOM_CODE, roomId: stub.id.toString(), creationId: 'creation-1' };
}

async function initialize(stub: DurableObjectStub<GameRoom>): Promise<InitializeRoomResult> {
  return initializeTestRoom(stub, {
    ...roomIdentity(stub),
    gameType: 'pictionary',
    hostUserId: HOST,
    config: CONFIG,
  });
}

let commandSeq = 0;

async function dispatch(
  stub: DurableObjectStub<GameRoom>,
  actorUserId: string,
  command: PictionaryPublicCommand,
): Promise<DispatchRoomResult> {
  commandSeq += 1;
  return stub.dispatchUserCommand({
    ...roomIdentity(stub),
    commandId: `cmd-${commandSeq}`,
    actorUserId,
    controlledSeat: null,
    command,
  });
}

function requireCommitted(result: DispatchRoomResult): void {
  if (result.kind !== 'decided') {
    throw new Error(`Expected decided command, received ${result.reason}`);
  }
  if (result.result.kind !== 'committed') {
    throw new Error(`Expected committed command, received ${result.result.reason}`);
  }
  if (result.result.outcome.kind !== 'success') {
    throw new Error(`Expected success outcome, received ${result.result.outcome.reason}`);
  }
}

async function send(
  stub: DurableObjectStub<GameRoom>,
  actorUserId: string,
  command: PictionaryPublicCommand,
): Promise<void> {
  requireCommitted(await dispatch(stub, actorUserId, command));
}

async function readState(stub: DurableObjectStub<GameRoom>): Promise<PictionaryState> {
  const snapshot = await stub.getSnapshot(roomIdentity(stub));
  if (snapshot === null) throw new Error('Expected a room snapshot');
  return PICTIONARY_STATE_CODEC.parse(snapshot.state);
}

/** Marks one seat's task done (「完成编辑」) or withdraws it (「继续编辑」). */
async function setReady(
  stub: DurableObjectStub<GameRoom>,
  state: PictionaryState,
  seat: number,
  isReady: boolean,
): Promise<void> {
  if (state.roundId === null) throw new Error('Expected a round');
  const task = getPictionaryTaskForSeat(state, seat);
  if (task === null) throw new Error('Expected current drawing task');
  await send(stub, seatUser(seat), {
    type: 'pictionary.task.ready.set',
    roundId: state.roundId,
    stepIndex: state.stepIndex,
    chainId: task.chain.id,
    isReady,
  });
}

/** Four seated humans in an untimed answering step, every seat done: the countdown is armed. */
async function armedAnsweringRoom(stub: DurableObjectStub<GameRoom>): Promise<PictionaryState> {
  await initialize(stub);
  for (let seat = 0; seat < 4; seat += 1) {
    await send(stub, seatUser(seat), {
      type: 'room.seat.take',
      seat,
      profile: { displayName: `P${seat}` },
    });
  }
  await send(stub, HOST, { type: 'pictionary.game.begin' });
  const started = await readState(stub);
  if (started.deadlineAt !== null) throw new Error('Expected an untimed answering phase');
  for (let seat = 0; seat < 4; seat += 1) await setReady(stub, started, seat, true);
  const state = await readState(stub);
  if (state.phase !== 'answering' || state.deadlineAt === null || state.roundId === null) {
    throw new Error('Expected an armed answering phase');
  }
  return state;
}

interface SettleRow {
  readonly business_key: string;
  readonly available_at: number;
  readonly status: string;
  readonly payload_json: string;
}

async function readSettleRow(stub: DurableObjectStub<GameRoom>): Promise<SettleRow | null> {
  let row: SettleRow | null = null;
  await runInDurableObject(stub, async (_instance: GameRoom, state) => {
    const rows = state.storage.sql
      .exec(
        `SELECT business_key, available_at, status, payload_json FROM effect_outbox
         WHERE effect_type = 'pictionary.settle.due'`,
      )
      .toArray();
    row = rows.length === 0 ? null : (rows[0] as unknown as SettleRow);
  });
  return row;
}

async function readAlarm(stub: DurableObjectStub<GameRoom>): Promise<number | null> {
  let alarm: number | null = null;
  await runInDurableObject(stub, async (_instance: GameRoom, state) => {
    alarm = await state.storage.getAlarm();
  });
  return alarm;
}

/**
 * Moves one armed deadline into the past: the persisted phase
 * deadline, the outbox row's delivery time, and the deadline pinned
 * inside the effect payload all shift together, exactly as time
 * passing would leave them — only the wall clock differs.
 */
async function fastForwardArmedDeadline(
  stub: DurableObjectStub<GameRoom>,
  pastDeadlineAt: number,
  delivery: 'scheduled' | 'manual' = 'scheduled',
): Promise<void> {
  await runInDurableObject(stub, async (_instance: GameRoom, state) => {
    const roomRow = state.storage.sql
      .exec<{ game_state: string }>('SELECT game_state FROM room_state WHERE id = 1')
      .one();
    const gameState = JSON.parse(roomRow.game_state) as { deadlineAt: number | null };
    gameState.deadlineAt = pastDeadlineAt;
    state.storage.sql.exec(
      'UPDATE room_state SET game_state = ? WHERE id = 1',
      JSON.stringify(gameState),
    );
    const effectRow = state.storage.sql
      .exec<{
        payload_json: string;
      }>(`SELECT payload_json FROM effect_outbox WHERE effect_type = 'pictionary.settle.due'`)
      .one();
    const payload = JSON.parse(effectRow.payload_json) as {
      payload: { deadlineAt: number };
    };
    payload.payload.deadlineAt = pastDeadlineAt;
    state.storage.sql.exec(
      'UPDATE effect_outbox SET available_at = ?, payload_json = ? WHERE effect_type = ?',
      pastDeadlineAt,
      JSON.stringify(payload),
      'pictionary.settle.due',
    );
    // The barrier must pause the same fireAlarm call that the test awaits, not an automatic delivery.
    if (delivery === 'manual') await state.storage.deleteAlarm();
    else await state.storage.setAlarm(pastDeadlineAt);
  });
}

async function fireAlarm(stub: DurableObjectStub<GameRoom>): Promise<void> {
  await runInDurableObject(stub, async (instance: GameRoom) => {
    await instance.alarm();
  });
}

describe('Pictionary scheduled settle (Durable Object)', () => {
  it.each(['directory', 'command id', 'profile update'] as const)(
    'checks the business pin across %s',
    async (gap) => {
      const stub = getStub();
      // A join or start alarm already draining can claim the deadline even after deleteAlarm().
      const wake = vi.spyOn(roomAlarm, 'requestWakeNoLaterThan').mockResolvedValue(undefined);
      const armed = await armedAnsweringRoom(stub).finally(() => wake.mockRestore());
      await fireAlarm(stub);
      await fastForwardArmedDeadline(stub, Date.now() - 1000, 'manual');
      // Keep each continuation in its own Workers I/O context.
      let entered = false;
      let released = false;
      const pause = async () => {
        entered = true;
        while (!released) await scheduler.wait(0);
      };
      const check = directory.assertRoomEffectDirectory;
      const makeId = effectIds.createEffectCommandId;
      const barrier =
        gap === 'directory'
          ? vi
              .spyOn(directory, 'assertRoomEffectDirectory')
              .mockImplementationOnce(async (...args) => {
                await pause();
                return check(...args);
              })
          : vi.spyOn(effectIds, 'createEffectCommandId').mockImplementationOnce(async (...args) => {
              await pause();
              return makeId(...args);
            });
      const alarm = fireAlarm(stub);
      try {
        await vi.waitFor(() => expect(entered).toBe(true));
        const player = env.GAME_ROOM.get(stub.id);
        if (gap === 'profile update') {
          await send(player, HOST, {
            type: 'room.profile.update',
            profile: { displayName: 'Renamed' },
          });
          released = true;
          await alarm;
          expect((await readState(player)).phase).toBe('settling');
          return;
        }
        await send(
          player,
          HOST,
          createPictionaryCommand(armed, { type: 'pictionary.phase.retrySettle' }, null),
        );
        const collecting = await readState(player);
        expect(collecting.phase).toBe('settling');
        for (let seat = 0; seat < 4; seat += 1) {
          await send(
            player,
            seatUser(seat),
            createPictionaryCommand(collecting, { type: 'pictionary.task.empty.submit' }, seat),
          );
        }
        const next = await readState(player);
        expect(next.phase).toBe('transition');
        if (next.deadlineAt === null) throw new Error('Expected a timed transition');
        // The next timer also becomes due; only its own effect may decide it.
        const clock = vi.spyOn(Date, 'now').mockReturnValue(next.deadlineAt + 1);
        try {
          released = true;
          await alarm;
        } finally {
          clock.mockRestore();
        }
        await runInDurableObject(stub, (_instance, state) => {
          const decisions = state.storage.sql
            .exec(
              "SELECT actor_id FROM command_receipts WHERE command_id LIKE 'pictionary:settle:%'",
            )
            .toArray();
          expect(decisions).toHaveLength(1);
          expect(decisions[0]?.actor_id).toContain(`cmd-${commandSeq}:`);
        });
      } finally {
        released = true;
        barrier.mockRestore();
        await alarm;
      }
    },
  );

  it('parks the settle effect at the deadline and settles answering on alarm', async () => {
    const stub = getStub();
    const armed = await armedAnsweringRoom(stub);
    const deadlineAt = armed.deadlineAt;
    if (deadlineAt === null || armed.roundId === null) {
      throw new Error('Expected an armed answering phase');
    }

    const row = await readSettleRow(stub);
    expect(row).not.toBeNull();
    await checkSettleArming(armed, JSON.parse(row!.payload_json), {
      roundId: `${armed.roundId}-old`,
      phaseRevision: armed.phaseRevision + 1,
      stepIndex: armed.stepIndex + 1,
      deadlineAt: deadlineAt + 1,
    });
    expect(row?.available_at).toBe(deadlineAt);
    expect(row?.status).toBe('pending');
    expect(row?.business_key).toBe(
      `pictionary:settle:${deadlineAt}:${armed.roundId}:${armed.phaseRevision}:${armed.stepIndex}`,
    );
    const payload = JSON.parse(row?.payload_json ?? '{}') as {
      payload: {
        roundId: string;
        phaseRevision: number;
        stepIndex: number;
        deadlineAt: number;
      };
    };
    expect(payload.payload).toEqual({
      roundId: armed.roundId,
      phaseRevision: armed.phaseRevision,
      stepIndex: armed.stepIndex,
      deadlineAt,
    });

    // Flush any immediate effects; afterwards the only pending
    // wake-up is the settle deadline itself.
    await fireAlarm(stub);
    expect(await readAlarm(stub)).toBe(deadlineAt);
    expect((await readState(stub)).phase).toBe('answering');

    const revisionBefore = (await stub.getSnapshot(roomIdentity(stub)))?.revision;
    await fastForwardArmedDeadline(stub, Date.now() - 1000);
    await fireAlarm(stub);

    const settled = await readState(stub);
    expect(settled.phase).toBe('settling');
    expect(await readSettleRow(stub)).toBeNull();
    const revisionAfter = (await stub.getSnapshot(roomIdentity(stub)))?.revision;
    expect(revisionAfter).toBe((revisionBefore ?? 0) + 1);

    // A repeated alarm never settles twice.
    await fireAlarm(stub);
    expect((await readState(stub)).phase).toBe('settling');
    expect((await stub.getSnapshot(roomIdentity(stub)))?.revision).toBe(revisionAfter);
  });

  it('drops a countdown 「继续编辑」 cleared, and parks a fresh one when every seat is done again', async () => {
    const stub = getStub();
    const armed = await armedAnsweringRoom(stub);
    await setReady(stub, armed, 2, false);
    const withdrawn = await readState(stub);
    expect(withdrawn.phase).toBe('answering');
    expect(withdrawn.deadlineAt).toBeNull();
    const revisionAfterWithdraw = (await stub.getSnapshot(roomIdentity(stub)))?.revision;

    // The parked delivery now arrives for an arming that is gone: it must
    // consume the effect without collecting. The pin no longer matches
    // (the deadline is null), so isCurrent no-ops before any dispatch.
    await runInDurableObject(stub, async (_instance: GameRoom, state) => {
      state.storage.sql.exec(
        'UPDATE effect_outbox SET available_at = ? WHERE effect_type = ?',
        Date.now() - 1000,
        'pictionary.settle.due',
      );
      await state.storage.setAlarm(Date.now() - 1000);
    });
    await fireAlarm(stub);
    expect((await readState(stub)).phase).toBe('answering');
    expect((await stub.getSnapshot(roomIdentity(stub)))?.revision).toBe(revisionAfterWithdraw);
    expect(await readSettleRow(stub)).toBeNull();

    // Done again: a fresh countdown, a fresh parked row at its deadline.
    await setReady(stub, withdrawn, 2, true);
    const rearmed = await readState(stub);
    if (rearmed.deadlineAt === null) throw new Error('Expected a re-armed countdown');
    expect((await readSettleRow(stub))?.available_at).toBe(rearmed.deadlineAt);
  });

  it('validates the settle effect and internal command strictly at the schema boundary', () => {
    const valid = {
      type: 'pictionary.settle.due',
      payload: { roundId: 'pictionary-round:x', phaseRevision: 1, stepIndex: 0, deadlineAt: 1000 },
    };
    expect(pictionaryEffectSchema.parse(valid)).toEqual(valid);
    expect(
      pictionaryEffectSchema.safeParse({
        ...valid,
        payload: { ...valid.payload, stepIndex: undefined },
      }).success,
    ).toBe(false);
    expect(
      pictionaryEffectSchema.safeParse({
        ...valid,
        payload: { ...valid.payload, extra: 1 },
      }).success,
    ).toBe(false);
    expect(
      pictionaryInternalCommandSchema.parse({ type: 'pictionary.phase.settleExpired' }),
    ).toEqual({ type: 'pictionary.phase.settleExpired' });
  });
});
