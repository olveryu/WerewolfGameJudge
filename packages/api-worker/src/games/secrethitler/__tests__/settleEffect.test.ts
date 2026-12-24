import {
  getSecrethitlerNightParticipants,
  projectSecrethitlerStateForUser,
  SECRETHITLER_NIGHT_VIEW_ACTION_KEY,
  SECRETHITLER_STATE_CODEC,
  secrethitlerActionId,
  type SecrethitlerEffect,
  type SecrethitlerInternalCommand,
  type SecrethitlerPublicCommand,
  type SecrethitlerState,
} from '@game-judge/game-engine/games/secrethitler/public';
import { createRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import { checkSettleArming } from '../../../../test/settleArming';
import type { WorkerEffectContext } from '../../../platform/gameModules/workerModule';
import { handleSecrethitlerEffect, secrethitlerEffectSchema } from '../effects';
import { secrethitlerWorkerModule } from '../module';

function armedVote() {
  const created = secrethitlerWorkerModule.createInitialState(
    { numberOfPlayers: 5, voteMode: 'public' },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1, commandId: 'create' },
  );
  if (created.kind !== 'created') throw new Error(created.reason);
  let state = created.state;
  let serial = 0;
  const effects: SecrethitlerEffect[] = [];
  const send = (command: SecrethitlerPublicCommand, controlledSeat: number | null = null) => {
    const commandId = `setup-${serial++}`;
    const decision = secrethitlerWorkerModule.decidePublic(state, command, {
      actor: { kind: 'user', userId: 'host' },
      controlledSeat: controlledSeat === 0 ? null : controlledSeat,
      commandId,
      nowMs: 1000,
      randomSeed: commandId,
    });
    if (decision.kind !== 'commit') throw new Error(`Setup rejected: ${decision.reason}`);
    state = decision.state;
    effects.push(...decision.effects);
  };
  send({ type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
  send({ type: 'room.seat.fillBots' });
  send({ type: 'secrethitler.roles.assign', gameSequence: 0 });
  for (const seat of state.livingSeats)
    send({ type: 'secrethitler.role.viewed', gameSequence: state.gameSequence }, seat);
  send({ type: 'secrethitler.game.begin', gameSequence: 1 });
  // Views open once the reveal narration has played.
  send({ type: 'secrethitler.audio.ack', audioBatchId: state.audioBatchId });
  for (const seat of getSecrethitlerNightParticipants(state)) {
    const phase = state.phase;
    if (phase.kind !== 'night' || phase.steps.current === null)
      throw new Error('Expected the current first-night step');
    send(
      {
        type: 'secrethitler.step.submit',
        gameSequence: state.gameSequence,
        submission: {
          stepId: phase.steps.current.stepId,
          serial: phase.steps.current.serial,
          actionKey: SECRETHITLER_NIGHT_VIEW_ACTION_KEY,
        },
      },
      seat,
    );
  }
  while (state.isAudioPlaying)
    send({ type: 'secrethitler.audio.ack', audioBatchId: state.audioBatchId });
  const election = state.phase;
  if (election.kind !== 'election') throw new Error('Expected election');
  const target = state.livingSeats.find((seat) => seat !== election.presidentSeat);
  if (target === undefined) throw new Error('Expected candidate');
  send(
    {
      actionId: secrethitlerActionId(state),
      type: 'secrethitler.government.preselect',
      chancellorSeatId: target,
    },
    election.presidentSeat,
  );
  send(
    {
      actionId: secrethitlerActionId(state),
      type: 'secrethitler.government.nominate',
      chancellorSeatId: target,
    },
    election.presidentSeat,
  );
  for (const seat of state.livingSeats)
    send(
      {
        actionId: secrethitlerActionId(state),
        type: 'secrethitler.government.castVote',
        vote: 'ja',
      },
      seat,
    );
  if (state.phase.kind !== 'voting' || state.phase.deadlineAt !== 6000)
    throw new Error('Expected armed vote');
  const armed = effects.filter((effect) => effect.type === 'secrethitler.settle.due');
  expect(armed).toHaveLength(1);
  return { state, effect: armed[0] };
}

it('derives distinct host and spectator views from the same voting state', () => {
  const state = SECRETHITLER_STATE_CODEC.parse(armedVote().state);
  expect(projectSecrethitlerStateForUser(state, 'host').model.myVote).toBe('ja');
  const spectator = projectSecrethitlerStateForUser(state, 'spectator');
  expect(spectator.controlled).toEqual([]);
  expect(spectator.model.myVote).toBeNull();
  expect(spectator.phase).not.toHaveProperty('votes');
});

it('replays a lobby command with the current deal', async ({ onTestFinished }) => {
  onTestFinished(deleteCurrentRoomAlarms);
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
  const identity = { roomId: stub.id.toString(), roomCode: '6732', creationId: 'sh-replay' };
  const hostUserId = 'sh-host';
  await env.DB.prepare('INSERT INTO users (id) VALUES (?)').bind(hostUserId).run();
  await initializeTestRoom(stub, {
    ...identity,
    gameType: 'secrethitler',
    hostUserId,
    config: { numberOfPlayers: 5, voteMode: 'public' },
  });
  const send = (command: SecrethitlerPublicCommand) =>
    stub.dispatchUserCommand({
      ...identity,
      commandId: command.type,
      command,
      actorUserId: hostUserId,
      controlledSeat: null,
    });
  const take = { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } } as const;
  await send(take);
  await send({ type: 'room.seat.fillBots' });
  const deal = await send({ type: 'secrethitler.roles.assign', gameSequence: 0 });
  if (deal.kind !== 'decided' || deal.result.kind !== 'committed') throw new Error('Deal failed');
  expect(deal.result.snapshot).toEqual(await stub.getSnapshot(identity));
  const replay = await send(take);
  if (replay.kind !== 'decided' || replay.result.kind !== 'committed') {
    throw new Error('Missing replay');
  }
  expect(replay.isReplay).toBe(true);
  expect(replay.result.snapshot).toEqual(deal.result.snapshot);
  expect(SECRETHITLER_STATE_CODEC.parse(replay.result.snapshot.state).phase.kind).toBe('viewing');
});

function settleContext(state: SecrethitlerState, nowMs: number) {
  const box = { state, commands: [] as SecrethitlerInternalCommand[] };
  const context: WorkerEffectContext<SecrethitlerState, SecrethitlerInternalCommand> = {
    bindings: env,
    effectId: 'settle-effect',
    state,
    roomIdentity: { roomId: 'room', roomCode: '1234', creationId: 'creation' },
    createdRevision: 10,
    deliveryAttemptCount: 1,
    publishUserEvent: vi.fn(async () => undefined),
    dispatchInternal: (commandId, command) => {
      box.commands.push(command);
      const decision = secrethitlerWorkerModule.decideInternal(box.state, command, {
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

describe('Secret Hitler scheduled vote settlement', () => {
  it('pins delivery to the active countdown and ignores stale effects', async () => {
    const { state, effect } = armedVote();
    if (effect.type !== 'secrethitler.settle.due') throw new Error('Expected settle effect');
    const businessContext = { originCommandId: 'last-vote', createdRevision: 10 };
    expect(secrethitlerWorkerModule.getEffectBusinessKey(effect, businessContext)).toBe(
      `secrethitler:settle:${state.gameSequence}:voting:1:6000`,
    );
    expect(secrethitlerWorkerModule.getEffectDeliveryAt?.(effect, businessContext)).toBe(6000);
    await checkSettleArming(state, effect, {
      gameSequence: state.gameSequence + 1,
      round: 2,
      deadlineAt: 6001,
      phase: 'resultVoting',
    });
    const { context, box } = settleContext(state, 6000);
    await handleSecrethitlerEffect(effect, context);
    expect(box.commands).toEqual([{ type: 'secrethitler.phase.settleExpired' }]);
    expect(box.state.phase.kind).toBe('publicResult');
    const result = box.state.phase;
    if (result.kind !== 'publicResult') throw new Error('Expected public result');
    const resultEffect = secrethitlerEffectSchema.parse({
      type: 'secrethitler.settle.due',
      payload: {
        gameSequence: state.gameSequence,
        phase: 'resultVoting',
        round: state.history.governments.length,
        deadlineAt: result.deadlineAt,
      },
    });
    if (resultEffect.type !== 'secrethitler.settle.due') throw new Error('Expected result effect');
    const stale = settleContext(box.state, result.deadlineAt);
    await handleSecrethitlerEffect(
      { ...resultEffect, payload: { ...resultEffect.payload, phase: 'resultVeto' } },
      stale.context,
    );
    expect(stale.box.commands).toEqual([]);
    const due = settleContext(box.state, result.deadlineAt);
    await handleSecrethitlerEffect(resultEffect, due.context);
    expect(due.box.commands).toEqual([{ type: 'secrethitler.phase.settleExpired' }]);
    expect(due.box.state.phase.kind).not.toBe('publicResult');
  });
});
