/** Final-delivery interruption remains recoverable until domain terminalization commits. */
import { FIB_STATE_CODEC } from '@game-judge/game-engine/games/fibking/public';
import * as Sentry from '@sentry/cloudflare';
import { env, runInDurableObject } from 'cloudflare:test';
import { expect, it, vi } from 'vitest';

import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import { RoomGateway } from '../../realtime/RoomGateway';
import { EffectOutbox, OUTBOX_MAX_ATTEMPTS } from '../EffectOutbox';
import { initializeRoomStorage } from '../storageSchema';

it('a delivery watchdog never pushes an earlier alarm (stale-socket sweep) later', async () => {
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
  await runInDurableObject(stub, async (_instance, state) => {
    await initializeRoomStorage(state.storage);
    state.storage.sql.exec(
      `INSERT INTO effect_outbox (
      id, origin_command_id, scope, game_type, effect_type, business_key, payload_json,
      status, attempt_count, available_at, created_revision, created_at
    ) VALUES ('effect', 'command', 'game', 'fibking', 'fibking.word.select', 'round',
      '{"type":"fibking.word.select","payload":{"roundId":"round","avoidWords":[]}}',
      'pending', 0, 0, 1, 0)`,
    );
    const now = Date.now();
    const sweepAt = now + 5_000;
    await state.storage.setAlarm(sweepAt);
    const outbox = new EffectOutbox(state.storage);
    const claimed = await outbox.claimNextDue(now);
    expect(claimed.kind).toBe('claimed');
    expect(await state.storage.getAlarm()).toBe(sweepAt);
  });
});

it('leases exhausted work without prematurely marking it failed', async () => {
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
  await runInDurableObject(stub, async (_instance, state) => {
    await initializeRoomStorage(state.storage);
    state.storage.sql.exec(
      `INSERT INTO effect_outbox (
      id, origin_command_id, scope, game_type, effect_type, business_key, payload_json,
      status, attempt_count, available_at, created_revision, created_at
    ) VALUES ('effect', 'command', 'game', 'fibking', 'fibking.word.select', 'round',
      '{"type":"fibking.word.select","payload":{"roundId":"round","avoidWords":[]}}',
      'pending', ?, 0, 1, 0)`,
      OUTBOX_MAX_ATTEMPTS,
    );
    const outbox = new EffectOutbox(state.storage);
    const claimed = await outbox.claimNextDue(Date.now());
    expect(claimed.kind).toBe('exhausted');
    if (claimed.kind !== 'exhausted') throw new Error('Expected exhausted claim');
    expect(outbox.hasPendingEffects()).toBe(true);
    expect(await state.storage.getAlarm()).toBe(claimed.effect.availableAt);
    const recovered = await outbox.claimNextDue(claimed.effect.availableAt);
    expect(recovered.kind).toBe('exhausted');
    outbox.markFailed(claimed.effect, new Error('terminal failure'), 2);
    expect(outbox.hasPendingEffects()).toBe(false);
    expect(outbox.hasOutstandingEffects()).toBe(true);
    await outbox.replayFailedEffect('replay', 'effect', 'dependency repaired', 3, () => true);
    await outbox.replayFailedEffect('replay', 'effect', 'dependency repaired', 3, () => true);
    expect(outbox.readReplay('replay')).toMatchObject({
      effect_id: 'effect',
      status: 'pending',
      requested_by: 'admin-token',
    });
    await expect(
      outbox.replayFailedEffect('replay', 'effect', 'different reason', 3, () => true),
    ).rejects.toThrow('identity conflict');
    outbox.markSucceeded('effect', 4);
    expect(outbox.readReplay('replay')).toMatchObject({ effect_id: 'effect', status: 'succeeded' });
    await outbox.replayFailedEffect('replay', 'effect', 'dependency repaired', 5, () => true);
    expect(outbox.hasPendingEffects()).toBe(false);
    await state.storage.deleteAlarm();
  });
});

it.each([OUTBOX_MAX_ATTEMPTS - 1, OUTBOX_MAX_ATTEMPTS])(
  'terminalizes Fib preparation at attempt count %i even without a directory entry',
  async (attemptCount) => {
    const stub = await createPreparingRoom();
    await runInDurableObject(stub, async (instance, state) => {
      state.storage.sql.exec(
        "UPDATE effect_outbox SET attempt_count = ?, available_at = 0 WHERE effect_type = 'fibking.word.select'",
        attemptCount,
      );
      // The same transaction also queued the directory write. Only make the game effect due.
      state.storage.sql.exec(
        "UPDATE effect_outbox SET available_at = ? WHERE effect_type = 'platform.room.gameStarted'",
        Date.now() + 60_000,
      );
      const capture = vi.spyOn(Sentry, 'captureException');
      try {
        await instance.alarm();
        expect(capture).toHaveBeenCalledExactlyOnceWith(expect.any(Error), {
          tags: { module: 'GameRoom', gameType: 'fibking', effectType: 'fibking.word.select' },
          extra: {
            roomId: stub.id.toString(),
            revision: 3,
            effectType: 'fibking.word.select',
            attemptCount: OUTBOX_MAX_ATTEMPTS,
          },
        });
      } finally {
        capture.mockRestore();
      }
      const snapshot = await instance.getSnapshot({
        roomCode: '4321',
        roomId: stub.id.toString(),
        creationId: 'terminal-test',
      });
      expect(FIB_STATE_CODEC.parse(snapshot?.state).phase).toBe('preparationFailed');
      expect(
        state.storage.sql
          .exec(
            "SELECT status, attempt_count FROM effect_outbox WHERE effect_type = 'fibking.word.select'",
          )
          .one(),
      ).toEqual({ status: 'failed', attempt_count: OUTBOX_MAX_ATTEMPTS });
      expect(
        state.storage.sql
          .exec(
            "SELECT COUNT(*) AS count FROM command_receipts WHERE command_type = 'fibking.round.failPreparation'",
          )
          .one(),
      ).toEqual({ count: 1 });
      await state.storage.deleteAlarm();
    });
  },
);

it('rolls back the terminal command and receipt when marking the outbox failed cannot commit', async () => {
  const stub = await createPreparingRoom();
  await runInDurableObject(stub, async (instance, state) => {
    state.storage.sql.exec(
      "UPDATE effect_outbox SET attempt_count = ?, available_at = 0 WHERE effect_type = 'fibking.word.select'",
      OUTBOX_MAX_ATTEMPTS,
    );
    state.storage.sql.exec(
      "CREATE TRIGGER reject_terminal BEFORE UPDATE OF status ON effect_outbox WHEN NEW.status = 'failed' BEGIN SELECT RAISE(ABORT, 'terminal write blocked'); END",
    );
    const broadcast = vi.spyOn(RoomGateway.prototype, 'broadcastState');
    const info = vi.spyOn(console, 'info');
    try {
      await expect(instance.alarm()).rejects.toThrow('terminal write blocked');
      expect(broadcast).not.toHaveBeenCalled();
      expect(JSON.stringify(info.mock.calls)).not.toContain('room command decided');
    } finally {
      broadcast.mockRestore();
      info.mockRestore();
    }
    const snapshot = await instance.getSnapshot({
      roomCode: '4321',
      roomId: stub.id.toString(),
      creationId: 'terminal-test',
    });
    expect(FIB_STATE_CODEC.parse(snapshot?.state).phase).toBe('preparing');
    expect(
      state.storage.sql
        .exec("SELECT status FROM effect_outbox WHERE effect_type = 'fibking.word.select'")
        .one(),
    ).toEqual({ status: 'pending' });
    expect(
      state.storage.sql
        .exec(
          "SELECT COUNT(*) AS count FROM command_receipts WHERE command_type = 'fibking.round.failPreparation'",
        )
        .one(),
    ).toEqual({ count: 0 });
    expect(await state.storage.getAlarm()).not.toBeNull();
    state.storage.sql.exec('DROP TRIGGER reject_terminal');
    state.storage.sql.exec(
      "UPDATE effect_outbox SET available_at = 0 WHERE effect_type = 'fibking.word.select'",
    );
    await instance.alarm();
    expect(
      state.storage.sql
        .exec("SELECT status FROM effect_outbox WHERE effect_type = 'fibking.word.select'")
        .one(),
    ).toEqual({ status: 'failed' });
    await state.storage.deleteAlarm();
  });
});

async function createPreparingRoom() {
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
  const identity = { roomCode: '4321', roomId: stub.id.toString(), creationId: 'terminal-test' };
  await initializeTestRoom(stub, {
    ...identity,
    gameType: 'fibking',
    hostUserId: 'host',
    config: { numberOfPlayers: 4, includesAdultWords: false },
  });
  // Lose the directory only after initialization, before any effect can run.
  await env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(identity.roomId).run();
  for (const command of [{ type: 'room.seat.fillBots' }, { type: 'fibking.roles.assign' }]) {
    const result = await stub.dispatchUserCommand({
      ...identity,
      actorUserId: 'host',
      controlledSeat: null,
      commandId: command.type,
      command,
    });
    if (result.kind !== 'decided' || result.result.kind !== 'committed')
      throw new Error('Preparing fixture command failed');
  }
  return stub;
}
