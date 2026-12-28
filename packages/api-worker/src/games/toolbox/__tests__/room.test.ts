import {
  projectToolboxStateForUser,
  TOOLBOX_STATE_CODEC,
  type ToolboxCommand,
  type ToolboxConfig,
  type ToolboxState,
  type ToolboxView,
} from '@game-judge/game-engine/games/toolbox/public';
import {
  createSyncFrame,
  parseServerFrame,
} from '@game-judge/game-engine/platform/realtime/protocol';
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, expect, it } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import type { GameRoomRuntime } from '../../../platform/room/GameRoomRuntime';
import { toolboxCreateConfigSchema, toolboxPublicCommandSchema } from '../schemas';

afterEach(deleteCurrentRoomAlarms);

const CONFIG: ToolboxConfig = {
  tools: ['dice', 'identity'],
  identity: {
    identities: [
      { name: '平民', description: '', count: 2 },
      { name: '卧底', description: '', count: 1 },
    ],
    cardsPerPlayer: 1,
  },
};

function active(state: ToolboxState) {
  if (state.phase.kind !== 'active') throw new Error('Toolbox session not active');
  return state.phase;
}

function ownPrivate(state: ToolboxState, userId: string) {
  const phase = active(state);
  return {
    kind: 'participant',
    hand: phase.identity.hands.find((entry) => entry.userId === userId)!.identityIndexes,
  };
}

it('shares receipts, sync and broadcasts while projecting separate hands and cups', async () => {
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
  const identity = { roomId: stub.id.toString(), roomCode: '6731', creationId: 'toolbox-private' };
  await env.DB.prepare(
    "INSERT INTO users (id) VALUES ('tb-host'), ('tb-player'), ('tb-watcher')",
  ).run();
  await initializeTestRoom(stub, {
    ...identity,
    gameType: 'toolbox',
    hostUserId: 'tb-host',
    config: { config: CONFIG, hostProfile: { displayName: '房主' } },
  });
  let serial = 0;
  const dispatch = async (command: ToolboxCommand, actorUserId = 'tb-host') => {
    const result = await stub.dispatchUserCommand({
      ...identity,
      commandId: `toolbox:${serial++}`,
      actorUserId,
      controlledSeat: null,
      command,
    });
    if (result.kind !== 'decided' || result.result.kind !== 'committed') {
      throw new Error(`Command ${command.type} did not commit`);
    }
    expect(result.result.outcome.kind).toBe('success');
    return TOOLBOX_STATE_CODEC.parse(result.result.snapshot.state);
  };
  const authority = async () => {
    const snapshot = await stub.getSnapshot(identity);
    if (snapshot === null) throw new Error('No authority');
    return TOOLBOX_STATE_CODEC.parse(snapshot.state);
  };

  await dispatch({ type: 'toolbox.member.join', profile: { displayName: '玩家' } }, 'tb-player');
  await dispatch({ type: 'toolbox.member.join', profile: { displayName: '观众' } }, 'tb-watcher');
  await dispatch({ type: 'room.profile.update', profile: { displayName: '新名字' } }, 'tb-player');
  await dispatch({ type: 'toolbox.seat.release' }, 'tb-watcher');
  await dispatch({ type: 'toolbox.session.begin', configVersion: 0 });
  const instanceId = (await authority()).dice!.instanceId;
  const hostReceipt = await dispatch({ type: 'toolbox.dice.roll', instanceId, cupVersion: 0 });

  const state = await authority();
  expect(hostReceipt).toEqual(state);
  const hostView = projectToolboxStateForUser(hostReceipt, 'tb-host');
  expect(hostView.viewerUserId).toBe('tb-host');
  if (hostView.phase.kind !== 'active') throw new Error('Receipt not active');
  expect(hostView.phase.participation).toEqual(ownPrivate(state, 'tb-host'));
  expect(ownPrivate(state, 'tb-host').hand).toHaveLength(1);
  expect(hostView.dice?.cup.stage).toBe('rolled');

  const assertPlayerView = (view: ToolboxView) => {
    expect(view.viewerUserId).toBe('tb-player');
    if (view.phase.kind !== 'active') throw new Error('View not active');
    expect(view.phase.participation).toEqual(ownPrivate(state, 'tb-player'));
    if (view.phase.participation.kind !== 'participant') throw new Error('Expected participant');
    expect(view.phase.participation.hand).toHaveLength(1);
    expect(view.dice?.cup.stage).toBe('unrolled');
    expect(view.roster.find((member) => member.userId === 'tb-player')?.profile).toMatchObject({
      displayName: '新名字',
    });
    expect(() => TOOLBOX_STATE_CODEC.parse(view)).toThrow();
  };

  await runInDurableObject(stub, async (instance: GameRoomRuntime, storage) => {
    const playerSocket = new WebSocketPair();
    const watcherSocket = new WebSocketPair();
    storage.acceptWebSocket(playerSocket[1], ['user:tb-player']);
    storage.acceptWebSocket(watcherSocket[1], ['user:tb-watcher']);
    playerSocket[1].serializeAttachment({ userId: 'tb-player', connectedAtMs: Date.now() });
    watcherSocket[1].serializeAttachment({ userId: 'tb-watcher', connectedAtMs: Date.now() });
    const playerMessages: unknown[] = [];
    const watcherMessages: unknown[] = [];
    playerSocket[0].addEventListener('message', (event) => {
      if (typeof event.data === 'string') playerMessages.push(JSON.parse(event.data));
    });
    watcherSocket[0].addEventListener('message', (event) => {
      if (typeof event.data === 'string') watcherMessages.push(JSON.parse(event.data));
    });
    playerSocket[0].accept();
    watcherSocket[0].accept();
    try {
      await instance.webSocketMessage(
        playerSocket[1],
        JSON.stringify(createSyncFrame('toolbox', 'player-sync', null)),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      const synced = parseServerFrame(playerMessages.at(-1), TOOLBOX_STATE_CODEC);
      if (synced.type !== 'SYNC_RESULT' || synced.outcome !== 'snapshot') {
        throw new Error('No sync snapshot');
      }
      expect(synced.snapshot.state).toEqual(hostReceipt);
      assertPlayerView(projectToolboxStateForUser(synced.snapshot.state, 'tb-player'));

      const reveal = await instance.dispatchUserCommand({
        ...identity,
        commandId: `toolbox:${serial++}`,
        actorUserId: 'tb-host',
        controlledSeat: null,
        command: { type: 'toolbox.dice.reveal', instanceId, cupVersion: 1 },
      });
      if (reveal.kind !== 'decided' || reveal.result.kind !== 'committed') {
        throw new Error('Reveal failed');
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      const update = parseServerFrame(playerMessages.at(-1), TOOLBOX_STATE_CODEC);
      if (update.type !== 'STATE_UPDATE') throw new Error('No player broadcast');
      expect(update.snapshot).toEqual(reveal.result.snapshot);
      assertPlayerView(projectToolboxStateForUser(update.snapshot.state, 'tb-player'));
      const watcherUpdate = parseServerFrame(watcherMessages.at(-1), TOOLBOX_STATE_CODEC);
      if (watcherUpdate.type !== 'STATE_UPDATE') throw new Error('No watcher broadcast');
      expect(watcherUpdate).toEqual(update);
      const watcher = projectToolboxStateForUser(watcherUpdate.snapshot.state, 'tb-watcher');
      expect(watcher.phase).toMatchObject({
        kind: 'active',
        participantCount: 2,
        participation: { kind: 'spectator' },
      });
      expect(watcher.dice?.cup.stage).toBe('unrolled');
    } finally {
      playerSocket[0].close();
      watcherSocket[0].close();
    }
  });

  await dispatch({
    type: 'toolbox.config.update',
    config: { ...CONFIG, tools: ['identity'] },
    configVersion: 0,
  });
  await dispatch({ type: 'toolbox.config.update', config: CONFIG, configVersion: 1 });
  const stale = await stub.dispatchUserCommand({
    ...identity,
    commandId: `toolbox:${serial++}`,
    actorUserId: 'tb-watcher',
    controlledSeat: null,
    command: { type: 'toolbox.dice.roll', instanceId, cupVersion: 0 },
  });
  expect(stale.kind).toBe('decided');
  if (stale.kind !== 'decided') throw new Error('No command decision');
  expect(stale.result).toMatchObject({ kind: 'rejected', reason: 'toolbox_cup_stale' });
});

it('rejects create configs the engine could not start from', () => {
  expect(
    toolboxCreateConfigSchema.safeParse({ config: CONFIG, hostProfile: { displayName: '房主' } })
      .success,
  ).toBe(true);
  for (const config of [
    { ...CONFIG, tools: [] },
    { ...CONFIG, tools: ['identity', 'dice'] },
    { ...CONFIG, tools: ['dice', 'dice'] },
    { ...CONFIG, identity: { identities: [], cardsPerPlayer: 1 } },
    {
      ...CONFIG,
      identity: {
        ...CONFIG.identity,
        identities: [CONFIG.identity.identities[0], CONFIG.identity.identities[0]],
      },
    },
    { ...CONFIG, extra: true },
  ]) {
    expect(
      toolboxCreateConfigSchema.safeParse({ config, hostProfile: { displayName: '房主' } }).success,
    ).toBe(false);
  }
});

it('validates roster profile commands at the worker boundary', () => {
  expect(
    toolboxCreateConfigSchema.safeParse({
      config: CONFIG,
      hostProfile: { displayName: '   ' },
    }).success,
  ).toBe(false);
  expect(
    toolboxPublicCommandSchema.safeParse({
      type: 'toolbox.member.join',
      profile: { displayName: '玩家' },
    }).success,
  ).toBe(true);
  expect(
    toolboxPublicCommandSchema.safeParse({
      type: 'toolbox.member.join',
      profile: { displayName: '' },
    }).success,
  ).toBe(false);
  expect(
    toolboxPublicCommandSchema.safeParse({
      type: 'toolbox.member.join',
      profile: { displayName: '玩家', extra: true },
    }).success,
  ).toBe(false);
});
