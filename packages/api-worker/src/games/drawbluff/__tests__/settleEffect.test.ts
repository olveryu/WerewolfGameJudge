import type {
  DrawbluffInternalCommand,
  DrawbluffPublicCommand,
  DrawbluffState,
} from '@game-judge/game-engine/games/drawbluff/public';
import { createRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';
import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';

import type { WorkerEffectContext } from '../../../platform/gameModules/workerModule';
import { drawbluffEffectSchema, handleDrawbluffEffect } from '../effects';
import { drawbluffWorkerModule } from '../module';

/** When the setup's commands, the last vote among them, are decided. */
const VOTES_AT_MS = 5000;
/** The deadline the last vote arms: the shared settle countdown after it. */
const DEADLINE_AT_MS = VOTES_AT_MS + SETTLE_COUNTDOWN_MS;

/** Four bot seats driven by the host up to the first picture with every vote in (countdown armed). */
function armedVoteCountdown(): DrawbluffState {
  const created = drawbluffWorkerModule.createInitialState(
    { numberOfPlayers: 4, rounds: 1, includesAdultWords: false },
    { roomCode: '4321', hostUserId: 'host', nowMs: 1, commandId: 'create' },
  );
  if (created.kind !== 'created') throw new Error(created.reason);
  let state = created.state;
  let serial = 0;
  const execution = () => {
    const commandId = `setup-${serial++}`;
    return { commandId, nowMs: VOTES_AT_MS, randomSeed: commandId };
  };
  const send = (command: DrawbluffPublicCommand, controlledSeat: number | null = null) => {
    const decision = drawbluffWorkerModule.decidePublic(state, command, {
      actor: { kind: 'user', userId: 'host' },
      controlledSeat,
      ...execution(),
    });
    if (decision.kind !== 'commit') throw new Error(`Setup rejected: ${decision.reason}`);
    state = decision.state;
  };
  const system = (command: DrawbluffInternalCommand) => {
    const decision = drawbluffWorkerModule.decideInternal(state, command, {
      actor: { kind: 'system', effectId: 'setup' },
      controlledSeat: null,
      ...execution(),
    });
    if (decision.kind !== 'commit') throw new Error(`Setup rejected: ${decision.reason}`);
    state = decision.state;
  };
  send({ type: 'room.seat.fillBots' });
  send({ type: 'drawbluff.game.begin' });
  const { gameSequence } = state;
  const round = 1;
  system({
    type: 'drawbluff.words.dealt',
    gameSequence,
    round,
    prompts: Array.from({ length: 12 }, (_, index) => `画题${index}`),
  });
  for (let seat = 0; seat < 4; seat += 1)
    send({ type: 'drawbluff.word.choose', gameSequence, round, word: `画题${seat * 3}` }, seat);
  for (let seat = 0; seat < 4; seat += 1) {
    send({ type: 'drawbluff.drawing.reserve', gameSequence, round }, seat);
    const reservation = state.match?.artworks.find((item) => item.artistSeat === seat)?.reservation;
    if (reservation == null) throw new Error('Expected a reservation');
    system({
      type: 'drawbluff.drawing.committed',
      gameSequence,
      round,
      seat,
      media: {
        entryId: reservation.entryId,
        objectKey: `key-${seat}`,
        byteLength: 1,
        sha256: 'a'.repeat(64),
      },
    });
  }
  for (const seat of [1, 2, 3])
    send(
      { type: 'drawbluff.answer.submit', gameSequence, round, pictureIndex: 0, text: `假${seat}` },
      seat,
    );
  const truth = state.match?.choices.find((choice) => choice.authorSeat === null);
  if (truth === undefined) throw new Error('Expected the true answer');
  for (const seat of [1, 2, 3])
    send(
      {
        type: 'drawbluff.vote.submit',
        gameSequence,
        round,
        pictureIndex: 0,
        optionId: truth.id,
      },
      seat,
    );
  if (state.match?.stage !== 'voting' || state.match.deadlineAt !== DEADLINE_AT_MS)
    throw new Error('Expected an armed vote countdown');
  return state;
}

function settleContext(state: DrawbluffState, nowMs: number) {
  const box = { state, commands: [] as DrawbluffInternalCommand[] };
  const context: WorkerEffectContext<DrawbluffState, DrawbluffInternalCommand> = {
    bindings: env,
    effectId: 'settle-effect',
    state,
    roomIdentity: { roomId: 'room', roomCode: '4321', creationId: 'creation' },
    createdRevision: 10,
    deliveryAttemptCount: 1,
    publishUserEvent: vi.fn(async () => undefined),
    dispatchInternal: (commandId, command) => {
      box.commands.push(command);
      const decision = drawbluffWorkerModule.decideInternal(box.state, command, {
        actor: { kind: 'system', effectId: 'settle-effect' },
        controlledSeat: null,
        commandId,
        nowMs,
        randomSeed: commandId,
      });
      if (decision.kind === 'reject')
        return Promise.resolve({ kind: 'rejected', commandId, reason: decision.reason });
      box.state = decision.state;
      return Promise.resolve(
        createRoomCommandResult({
          kind: 'committed',
          commandId,
          state: decision.state,
          revision: 11,
          outcome: { kind: 'success' },
        }),
      );
    },
  };
  return { context, box };
}

describe('Drawbluff scheduled vote reveal', () => {
  it('parks the settle until the countdown ends and ignores stale deliveries', async () => {
    const state = armedVoteCountdown();
    const effect = drawbluffEffectSchema.parse({
      type: 'drawbluff.settle.due',
      payload: { gameSequence: state.gameSequence, round: 1, deadlineAt: DEADLINE_AT_MS },
    });
    if (effect.type !== 'drawbluff.settle.due') throw new Error('Expected settle effect');
    const businessContext = { originCommandId: 'last-vote', createdRevision: 10 };
    expect(drawbluffWorkerModule.getEffectBusinessKey(effect, businessContext)).toBe(
      `drawbluff:settle:${state.gameSequence}:1:${DEADLINE_AT_MS}`,
    );
    expect(drawbluffWorkerModule.getEffectDeliveryAt?.(effect, businessContext)).toBe(
      DEADLINE_AT_MS,
    );
    for (const payload of [
      { ...effect.payload, gameSequence: state.gameSequence + 1 },
      { ...effect.payload, round: 2 },
      { ...effect.payload, deadlineAt: DEADLINE_AT_MS + 1 },
    ]) {
      const { context, box } = settleContext(state, DEADLINE_AT_MS);
      await handleDrawbluffEffect({ type: 'drawbluff.settle.due', payload }, context);
      expect(box.commands).toEqual([]);
    }
    const { context, box } = settleContext(state, DEADLINE_AT_MS);
    await handleDrawbluffEffect(effect, context);
    expect(box.commands).toEqual([{ type: 'drawbluff.phase.settleExpired' }]);
    expect(box.state.match?.stage).toBe('reveal');
  });
});
