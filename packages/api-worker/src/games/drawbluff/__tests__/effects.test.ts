import {
  type DrawbluffCommand,
  drawbluffEngine,
  type DrawbluffInternalCommand,
  type DrawbluffState,
} from '@game-judge/game-engine/games/drawbluff/public';
import { createRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { env } from 'cloudflare:test';
import { beforeEach, expect, it, vi } from 'vitest';

import type { WorkerEffectContext } from '../../../platform/gameModules/workerModule';
import { handleDrawbluffEffect } from '../effects';
import { drawbluffWorkerModule } from '../module';
import { drawbluffPublicCommandSchema } from '../schemas';

function waitingState(): DrawbluffState {
  let state = drawbluffEngine.createInitialState(
    { numberOfPlayers: 4, rounds: 1, includesAdultWords: false },
    { roomCode: '4321', hostUserId: 'host', nowMs: 1, commandId: 'create' },
  );
  const send = (command: DrawbluffCommand) => {
    const decision = drawbluffEngine.decide(state, command, {
      actor: { kind: 'user', userId: 'host' },
      controlledSeat: null,
      nowMs: 1,
      commandId: command.type,
      randomSeed: command.type,
    });
    if (decision.kind === 'reject') throw new Error(decision.reason);
    state = decision.events.reduce(drawbluffEngine.evolve, state);
  };
  send({ type: 'room.seat.fillBots' });
  send({ type: 'drawbluff.game.begin' });
  return state;
}

beforeEach(async () => {
  await env.DB.exec('DELETE FROM drawbluff_words');
});

it('rejects fake answers beyond the shared length limit at the command boundary', () => {
  const command = {
    type: 'drawbluff.answer.ready.set',
    gameSequence: 1,
    round: 1,
    pictureIndex: 0,
    isReady: true,
    text: '字'.repeat(33),
  };
  expect(drawbluffPublicCommandSchema.safeParse(command).success).toBe(false);
  expect(
    drawbluffPublicCommandSchema.safeParse({ ...command, text: '字'.repeat(32) }).success,
  ).toBe(true);
});

it('reports insufficient inventory through an internal failure command', async () => {
  const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const state = waitingState();
  const commands: DrawbluffInternalCommand[] = [];
  const context: WorkerEffectContext<DrawbluffState, DrawbluffInternalCommand> = {
    bindings: env,
    effectId: 'words-effect',
    state,
    roomIdentity: { roomId: 'room', roomCode: '4321', creationId: 'creation' },
    createdRevision: 1,
    deliveryAttemptCount: 1,
    dispatchInternal: (commandId, command) => {
      commands.push(command);
      return Promise.resolve(
        createRoomCommandResult({
          kind: 'committed',
          commandId,
          state,
          revision: 1,
          outcome: { kind: 'success' },
        }),
      );
    },
    publishUserEvent: () => Promise.resolve(),
  };
  const effect = { type: 'drawbluff.words.deal', payload: { gameSequence: 1, round: 1 } } as const;
  await handleDrawbluffEffect(effect, context);
  expect(commands).toEqual([
    { type: 'drawbluff.words.failed', gameSequence: 1, round: 1, reason: 'inventory' },
  ]);
  expect(report).toHaveBeenCalledWith(
    expect.stringContaining(
      '"roomCode":"4321","gameSequence":1,"round":1,"requestedCount":12,"drawnCount":0,"poolSize":0',
    ),
  );
  report.mockRestore();
  expect(drawbluffWorkerModule.getEffectFailureCommand(effect, state)).toEqual({
    type: 'drawbluff.words.failed',
    gameSequence: 1,
    round: 1,
    reason: 'failure',
  });
});
