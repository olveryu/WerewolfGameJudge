/** RoomGateway COMMAND dispatch: result routing, backpressure, and failure mapping. */

import {
  type GameTemplate,
  WEREWOLF_STATE_CODEC,
  werewolfEngine,
} from '@game-judge/game-engine/games/werewolf/public';
import { createRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { REASON_NO_STATE } from '@game-judge/game-engine/platform/protocol/reasons';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { REALTIME_CLOSE_CODE } from '@game-judge/game-engine/platform/realtime/closeCodes';
import * as protocol from '@game-judge/game-engine/platform/realtime/protocol';
import {
  createCommandFrame,
  createSyncFrame,
  parseServerFrame,
} from '@game-judge/game-engine/platform/realtime/protocol';
import * as Sentry from '@sentry/cloudflare';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../../../env';
import type { CommandDispatch } from '../../commands/CommandPipeline';
import type { DispatchRoomCommand } from '../../room/types';
import { MAX_PENDING_COMMANDS_PER_SOCKET, RoomGateway, type RoomGatewayDeps } from '../RoomGateway';

const TEMPLATE: GameTemplate = {
  name: 'Room gateway',
  numberOfPlayers: 4,
  roles: ['wolf', 'seer', 'villager', 'villager'],
};

const IDENTITY = {
  gameType: 'werewolf',
  roomCode: '1234',
  roomId: 'room-1234',
  creationId: 'creation-1',
} as const;

function createState() {
  return werewolfEngine.createInitialState(
    { templateRoles: TEMPLATE.roles },
    { roomCode: '1234', hostUserId: 'HOST', nowMs: 1, commandId: 'create-gateway-test' },
  );
}

function createCommittedDispatch(commandId: string): CommandDispatch {
  return {
    kind: 'decided',
    diagnostic: { roomCode: '1234', gameType: 'werewolf', revision: 4, source: 'user' },
    result: createRoomCommandResult({
      kind: 'committed',
      commandId,
      state: createState(),
      revision: 4,
      outcome: { kind: 'success' },
    }),
    isReplay: false,
    shouldBroadcast: true,
    commandType: 'room.seat.take',
  };
}

interface CollectedSocket {
  readonly client: WebSocket;
  readonly server: WebSocket;
  readonly messages: string[];
  readonly closes: Array<{ code: number; reason: string }>;
}

function createSocketPair(): CollectedSocket {
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  const messages: string[] = [];
  const closes: Array<{ code: number; reason: string }> = [];
  client.addEventListener('message', (event) => {
    messages.push(String(event.data));
  });
  client.addEventListener('close', (event) => {
    closes.push({ code: event.code, reason: event.reason });
  });
  client.accept();
  return { client, server, messages, closes };
}

function createCtx(sockets: WebSocket[]): DurableObjectState {
  return {
    id: { toString: () => IDENTITY.roomId },
    setWebSocketAutoResponse: () => {},
    acceptWebSocket: (socket: WebSocket) => {
      socket.accept();
    },
    getWebSockets: () => sockets.filter((socket) => socket.readyState === WebSocket.OPEN),
    getWebSocketAutoResponseTimestamp: () => null,
    storage: {
      getAlarm: async () => null,
      setAlarm: async () => {},
      deleteAlarm: async () => {},
    },
  } as unknown as DurableObjectState;
}

function createGateway(
  sockets: WebSocket[],
  depsOverrides: Partial<RoomGatewayDeps> = {},
  ctx = createCtx(sockets),
): {
  gateway: RoomGateway;
  traffic: Array<unknown>;
  calls: Array<DispatchRoomCommand>;
} {
  const traffic: Array<unknown> = [];
  const calls: Array<DispatchRoomCommand> = [];
  const env = {
    REQUEST_TRAFFIC: {
      writeDataPoint: (point: unknown) => {
        traffic.push(point);
      },
    },
    CF_VERSION_METADATA: { id: 'test-deployment' },
  } as unknown as Env;
  const deps: RoomGatewayDeps = {
    readSnapshot: () => null,
    readRoomIdentity: () => IDENTITY,
    dispatchCommand: async (request) => {
      calls.push(request);
      return createCommittedDispatch(request.commandId);
    },
    ...depsOverrides,
  };
  return { gateway: new RoomGateway(ctx, env, deps), traffic, calls };
}

async function waitFor(label: string, check: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000;
  for (;;) {
    if (check()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function tick(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

function trafficIndexes(traffic: Array<unknown>): string[] {
  return traffic.flatMap((point) => {
    if (typeof point !== 'object' || point === null || !('indexes' in point)) return [];
    const indexes: unknown = point.indexes;
    return Array.isArray(indexes)
      ? indexes.filter((index): index is string => typeof index === 'string')
      : [];
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([1, 8, 12, 20])(
  'skips only provably idle sweeps with %i staggered peers',
  async (count) => {
    const peers = Array.from({ length: count }, createSocketPair);
    const sockets = peers.map(({ server }) => server);
    const start = 100_000;
    let now = start;
    const ctx = createCtx(sockets);
    const lastPing = vi
      .spyOn(ctx, 'getWebSocketAutoResponseTimestamp')
      .mockImplementation(
        (socket) =>
          new Date(
            now - ((now - start + Math.floor((sockets.indexOf(socket) * 25_000) / count)) % 25_000),
          ),
      );
    const { gateway } = createGateway(sockets, {}, ctx);
    for (const [index, socket] of sockets.entries()) {
      await gateway.accept(socket, String(index), start);
    }
    let sweeps = 0;
    while (now < start + 1_800_000) {
      const next = gateway.nextSweepAt(now);
      if (!next || next <= now) throw new Error('Expected future sweep');
      now = next;
      gateway.sweep(now);
      sweeps++;
    }
    expect(sweeps).toBe(30);
    lastPing.mockReturnValue(new Date(now));
    expect(gateway.nextSweepAt(now + 30_000)).toBe(now + 60_000);
    expect(gateway.nextSweepAt(now + 60_001)).toBe(now + 60_001);
    gateway.sweep(now + 60_001);
    expect(gateway.nextSweepAt(now + 60_001)).toBeNull();
    for (const peer of peers) peer.client.close();
  },
);

describe('RoomGateway COMMAND', () => {
  it('answers a decided COMMAND_RESULT only to the sending socket', async () => {
    const sender = createSocketPair();
    const bystander = createSocketPair();
    const { gateway, traffic, calls } = createGateway([sender.server, bystander.server]);
    await gateway.accept(sender.server, 'user-a', 1000);
    await gateway.accept(bystander.server, 'user-b', 1000);

    await gateway.handleMessage(
      sender.server,
      JSON.stringify(
        createCommandFrame('werewolf', 'cmd-1', '1234', { type: 'room.seat.take', seat: 2 }, 2),
      ),
    );

    await waitFor('COMMAND_RESULT', () => sender.messages.length === 1);
    expect(parseServerFrame(JSON.parse(sender.messages[0]), WEREWOLF_STATE_CODEC)).toMatchObject({
      type: 'COMMAND_RESULT',
      commandId: 'cmd-1',
      outcome: 'decided',
    });
    expect(calls).toEqual([
      {
        roomCode: '1234',
        commandId: 'cmd-1',
        actor: { kind: 'user', userId: 'user-a' },
        controlledSeat: 2,
        command: { type: 'room.seat.take', seat: 2 },
      },
    ]);
    await tick();
    expect(bystander.messages).toEqual([]);
    expect(bystander.closes).toEqual([]);
    expect(trafficIndexes(traffic)).toContain('websocket:COMMAND');
    expect(trafficIndexes(traffic)).toContain('websocket:COMMAND_RESULT');
  });

  it('answers unavailable when the pipeline has no room', async () => {
    const socket = createSocketPair();
    const { gateway } = createGateway([socket.server], {
      dispatchCommand: async () => ({ kind: 'unavailable', reason: REASON_NO_STATE }),
    });
    await gateway.accept(socket.server, 'user-a', 1000);

    await gateway.handleMessage(
      socket.server,
      JSON.stringify(
        createCommandFrame('werewolf', 'cmd-1', '1234', { type: 'room.seat.take', seat: 2 }, 2),
      ),
    );

    await waitFor('COMMAND_RESULT', () => socket.messages.length === 1);
    expect(parseServerFrame(JSON.parse(socket.messages[0]), WEREWOLF_STATE_CODEC)).toEqual({
      type: 'COMMAND_RESULT',
      commandId: 'cmd-1',
      outcome: 'unavailable',
    });
    expect(socket.closes).toEqual([]);
    expect(socket.server.readyState).toBe(WebSocket.OPEN);
  });

  it('answers unavailable without dispatching when the room identity is missing', async () => {
    const socket = createSocketPair();
    const { gateway, calls } = createGateway([socket.server], {
      readRoomIdentity: () => null,
    });
    await gateway.accept(socket.server, 'user-a', 1000);

    await gateway.handleMessage(
      socket.server,
      JSON.stringify(
        createCommandFrame('werewolf', 'cmd-1', '1234', { type: 'room.seat.take', seat: 2 }, 2),
      ),
    );

    await waitFor('COMMAND_RESULT', () => socket.messages.length === 1);
    expect(parseServerFrame(JSON.parse(socket.messages[0]), WEREWOLF_STATE_CODEC)).toEqual({
      type: 'COMMAND_RESULT',
      commandId: 'cmd-1',
      outcome: 'unavailable',
    });
    expect(calls).toEqual([]);
  });

  it('closes 1002 when the frame room code does not match the room', async () => {
    const socket = createSocketPair();
    const { gateway, calls } = createGateway([socket.server]);
    await gateway.accept(socket.server, 'user-a', 1000);

    await gateway.handleMessage(
      socket.server,
      JSON.stringify(
        createCommandFrame('werewolf', 'cmd-1', '9999', { type: 'room.seat.take', seat: 2 }, 2),
      ),
    );

    await waitFor('close', () => socket.closes.length === 1);
    expect(socket.closes[0]).toEqual({
      code: REALTIME_CLOSE_CODE.PROTOCOL_ERROR,
      reason: 'protocol_error',
    });
    expect(calls).toEqual([]);
  });

  it('closes 1002 when a raw frame carries a command or seat the protocol refuses', async () => {
    const noType = createSocketPair();
    const negativeSeat = createSocketPair();
    const { gateway, calls } = createGateway([noType.server, negativeSeat.server]);
    await gateway.accept(noType.server, 'user-a', 1000);
    await gateway.accept(negativeSeat.server, 'user-a', 1000);

    await gateway.handleMessage(
      noType.server,
      JSON.stringify({
        ...createCommandFrame('werewolf', 'cmd-1', '1234', { type: 'x' }, 2),
        command: { seat: 2 },
      }),
    );
    await gateway.handleMessage(
      negativeSeat.server,
      JSON.stringify({
        ...createCommandFrame('werewolf', 'cmd-2', '1234', { type: 'room.seat.take' }, 2),
        controlledSeat: -1,
      }),
    );

    await waitFor('closes', () => noType.closes.length === 1 && negativeSeat.closes.length === 1);
    expect(noType.closes[0]?.code).toBe(REALTIME_CLOSE_CODE.PROTOCOL_ERROR);
    expect(negativeSeat.closes[0]?.code).toBe(REALTIME_CLOSE_CODE.PROTOCOL_ERROR);
    expect(calls).toEqual([]);
  });

  it.each([
    { type: 'SYNC', requestId: 'old', knownRevision: null },
    {
      type: 'COMMAND',
      roomCode: '1234',
      commandId: 'old',
      command: { type: 'werewolf.roles.assign' },
      controlledSeat: null,
    },
    { ...createSyncFrame('werewolf', 'future', 11), contract: -1 },
    { ...createSyncFrame('werewolf', 'retired', null), contract: 2 },
    {
      ...createCommandFrame('werewolf', 'future', '1234', { type: 'room.seat.leave' }, null),
      contract: -1,
    },
  ])('stops incompatible $type before room dispatch', async (frame) => {
    const socket = createSocketPair();
    const { gateway, calls } = createGateway([socket.server]);
    await gateway.accept(socket.server, 'user-a', 1000);
    await gateway.handleMessage(socket.server, JSON.stringify(frame));
    await waitFor('close', () => socket.closes.length === 1);
    expect(socket.closes[0]).toEqual({
      code: REALTIME_CLOSE_CODE.PROTOCOL_ERROR,
      reason: 'version_mismatch',
    });
    expect(calls).toEqual([]);
  });

  it.each([
    createSyncFrame('werewolf', 'first', null),
    createSyncFrame('werewolf', 'resume', 4),
    createCommandFrame(
      'werewolf',
      'old',
      '1234',
      { type: 'room.seat.leave', gameType: 'avalon' },
      null,
    ),
  ])('checks the stored game on every $type even on an established socket', async (frame) => {
    const socket = createSocketPair();
    const readSnapshot = vi.fn(() => createRoomSnapshot(createState(), 4));
    const { gateway, calls } = createGateway([socket.server], { readSnapshot });
    await gateway.accept(socket.server, 'user-a', 1000);
    await gateway.handleMessage(
      socket.server,
      JSON.stringify(createSyncFrame('werewolf', 'initial', null)),
    );
    await waitFor('initial sync', () => socket.messages.length === 1);
    const original = protocol.getRoomContract;
    vi.spyOn(protocol, 'getRoomContract').mockImplementation((game) =>
      game === 'werewolf' ? 99 : original(game),
    );
    await gateway.handleMessage(socket.server, JSON.stringify(frame));
    await waitFor('version close', () => socket.closes.length === 1);
    expect(socket.closes).toEqual([{ code: 1002, reason: 'version_mismatch' }]);
    expect(readSnapshot).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
  });

  it.each([1, 2])('requires a refresh for Forehead contract %i', async (contract) => {
    const old = createSocketPair();
    const { gateway, calls } = createGateway([old.server], {
      readRoomIdentity: () => ({ ...IDENTITY, gameType: 'forehead' }),
    });
    await gateway.accept(old.server, 'user-a', 1000);
    await gateway.handleMessage(
      old.server,
      JSON.stringify({ ...createSyncFrame('forehead', 'legacy', null), contract }),
    );
    await waitFor('version close', () => old.closes.length === 1);
    expect(old.closes).toEqual([{ code: 1002, reason: 'version_mismatch' }]);
    expect(old.messages).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('still syncs a Werewolf client on the default contract after the Forehead upgrade', async () => {
    const compatible = createSocketPair();
    const snapshot = createRoomSnapshot(createState(), 4);
    const { gateway } = createGateway([compatible.server], { readSnapshot: () => snapshot });
    await gateway.accept(compatible.server, 'user-a', 1000);
    await gateway.handleMessage(
      compatible.server,
      JSON.stringify({ ...createSyncFrame('werewolf', 'existing', null), contract: 1 }),
    );
    await waitFor('compatible sync', () => compatible.messages.length === 1);
    expect(
      parseServerFrame(JSON.parse(compatible.messages[0]), WEREWOLF_STATE_CODEC),
    ).toMatchObject({
      type: 'SYNC_RESULT',
      outcome: 'snapshot',
      snapshot,
    });
    expect(compatible.closes).toEqual([]);
  });

  it('continues dispatching commands for a game unaffected by another game upgrade', async () => {
    const original = protocol.getRoomContract;
    vi.spyOn(protocol, 'getRoomContract').mockImplementation((game) =>
      game === 'avalon' ? 99 : original(game),
    );
    const compatible = createSocketPair();
    const { gateway, calls } = createGateway([compatible.server]);
    await gateway.accept(compatible.server, 'user-a', 1000);
    await gateway.handleMessage(
      compatible.server,
      JSON.stringify(
        createCommandFrame('werewolf', 'ok', '1234', { type: 'room.seat.leave' }, null),
      ),
    );
    await waitFor('compatible command', () => compatible.messages.length === 1);
    expect(calls).toHaveLength(1);
    expect(compatible.closes).toEqual([]);
  });

  it('closes 1002 for a malformed frame', async () => {
    const socket = createSocketPair();
    const { gateway } = createGateway([socket.server]);
    await gateway.accept(socket.server, 'user-a', 1000);

    await gateway.handleMessage(socket.server, 'not-json');

    await waitFor('close', () => socket.closes.length === 1);
    expect(socket.closes[0]?.code).toBe(REALTIME_CLOSE_CODE.PROTOCOL_ERROR);
  });

  it('throttles past the per-socket pending cap without closing the socket', async () => {
    const socket = createSocketPair();
    const dispatched: Array<DispatchRoomCommand> = [];
    const { gateway } = createGateway([socket.server], {
      dispatchCommand: (request) => {
        dispatched.push(request);
        return new Promise<CommandDispatch>(() => {});
      },
    });
    await gateway.accept(socket.server, 'user-a', 1000);

    for (let i = 1; i <= MAX_PENDING_COMMANDS_PER_SOCKET; i += 1) {
      void gateway.handleMessage(
        socket.server,
        JSON.stringify(
          createCommandFrame(
            'werewolf',
            `cmd-${i}`,
            '1234',
            { type: 'room.seat.take', seat: 2 },
            2,
          ),
        ),
      );
    }
    await gateway.handleMessage(
      socket.server,
      JSON.stringify(
        createCommandFrame(
          'werewolf',
          `cmd-${MAX_PENDING_COMMANDS_PER_SOCKET + 1}`,
          '1234',
          { type: 'room.seat.take', seat: 2 },
          2,
        ),
      ),
    );

    await waitFor('throttled result', () => socket.messages.length === 1);
    expect(parseServerFrame(JSON.parse(socket.messages[0]), WEREWOLF_STATE_CODEC)).toEqual({
      type: 'COMMAND_RESULT',
      commandId: `cmd-${MAX_PENDING_COMMANDS_PER_SOCKET + 1}`,
      outcome: 'throttled',
    });
    expect(dispatched).toHaveLength(MAX_PENDING_COMMANDS_PER_SOCKET);
    expect(socket.closes).toEqual([]);
    expect(socket.server.readyState).toBe(WebSocket.OPEN);
  });
});

describe('RoomGateway SYNC regression', () => {
  it('still closes 4003 on SYNC when the room has no snapshot', async () => {
    const socket = createSocketPair();
    const { gateway } = createGateway([socket.server]);
    await gateway.accept(socket.server, 'user-a', 1000);

    await gateway.handleMessage(
      socket.server,
      JSON.stringify(createSyncFrame('werewolf', 'sync-1', null)),
    );

    await waitFor('close', () => socket.closes.length === 1);
    expect(socket.closes[0]).toEqual({
      code: REALTIME_CLOSE_CODE.STATE_UNAVAILABLE,
      reason: 'state_unavailable',
    });
  });

  it('does not close 4003 on COMMAND when the room has no snapshot', async () => {
    const socket = createSocketPair();
    const { gateway } = createGateway([socket.server], {
      readRoomIdentity: () => null,
    });
    await gateway.accept(socket.server, 'user-a', 1000);

    await gateway.handleMessage(
      socket.server,
      JSON.stringify(
        createCommandFrame('werewolf', 'cmd-1', '1234', { type: 'room.seat.take', seat: 2 }, 2),
      ),
    );

    await waitFor('COMMAND_RESULT', () => socket.messages.length === 1);
    expect(socket.closes).toEqual([]);
    expect(parseServerFrame(JSON.parse(socket.messages[0]), WEREWOLF_STATE_CODEC)).toMatchObject({
      type: 'COMMAND_RESULT',
      outcome: 'unavailable',
    });
  });

  it('still answers SYNC with a snapshot or a current marker', async () => {
    const socket = createSocketPair();
    const { gateway } = createGateway([socket.server], {
      readSnapshot: () => createRoomSnapshot(createState(), 4),
    });
    await gateway.accept(socket.server, 'user-a', 1000);

    await gateway.handleMessage(
      socket.server,
      JSON.stringify(createSyncFrame('werewolf', 'sync-1', null)),
    );
    await gateway.handleMessage(
      socket.server,
      JSON.stringify(createSyncFrame('werewolf', 'sync-2', 4)),
    );

    await waitFor('SYNC_RESULTs', () => socket.messages.length === 2);
    expect(parseServerFrame(JSON.parse(socket.messages[0]), WEREWOLF_STATE_CODEC)).toMatchObject({
      type: 'SYNC_RESULT',
      requestId: 'sync-1',
      outcome: 'snapshot',
      snapshot: { revision: 4 },
    });
    expect(parseServerFrame(JSON.parse(socket.messages[1]), WEREWOLF_STATE_CODEC)).toEqual({
      type: 'SYNC_RESULT',
      requestId: 'sync-2',
      outcome: 'current',
      revision: 4,
    });
  });
});

function infoLines(spy: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return spy.mock.calls.map(([line]) => {
    const parsed: unknown = JSON.parse(String(line));
    if (typeof parsed !== 'object' || parsed === null) throw new Error('log line is not an object');
    return Object.fromEntries(Object.entries(parsed));
  });
}

it('keeps public seat notifications without naming private actions in broadcasts', async () => {
  const socket = createSocketPair();
  const { gateway } = createGateway([socket.server]);
  await gateway.accept(socket.server, 'user-a', 1000);
  try {
    gateway.broadcastState(createRoomSnapshot(createState(), 5), 'room.seat.kick');
    gateway.broadcastState(createRoomSnapshot(createState(), 6), 'werewolf.sheriff.vote');
    await waitFor('two updates', () => socket.messages.length === 2);
    expect(
      socket.messages.map((message) => parseServerFrame(JSON.parse(message), WEREWOLF_STATE_CODEC)),
    ).toMatchObject([
      { type: 'STATE_UPDATE', commandType: 'room.seat.kick' },
      { type: 'STATE_UPDATE', commandType: null },
    ]);
  } finally {
    socket.client.close();
  }
});

it('counts shared payload bytes for every open recipient in one traffic record', async () => {
  const a = createSocketPair();
  const b = createSocketPair();
  const { gateway, traffic } = createGateway([a.server, b.server]);
  await gateway.accept(a.server, 'user-a', 1000);
  await gateway.accept(b.server, 'user-b', 1000);
  gateway.broadcastState(createRoomSnapshot(createState(), 5), 'room.seat.take');
  await waitFor('both updates', () => a.messages.length === 1 && b.messages.length === 1);
  expect(a.messages).toEqual(b.messages);
  const bytes = new TextEncoder().encode(a.messages[0]).byteLength;
  expect(traffic).toEqual([
    expect.objectContaining({
      indexes: ['websocket:STATE_UPDATE'],
      doubles: [bytes, 2, bytes * 2],
    }),
  ]);
  a.client.close();
  b.client.close();
});

describe('RoomGateway delivery and failure reporting', () => {
  it('reports invalid JSON once without including parser excerpts', async () => {
    const socket = createSocketPair();
    const { gateway } = createGateway([socket.server]);
    await gateway.accept(socket.server, 'user-a', 1000);
    const capture = vi.spyOn(Sentry, 'captureException');
    const errors = vi.spyOn(console, 'error');
    await gateway.handleMessage(socket.server, 'private-name');
    expect(capture).toHaveBeenCalledOnce();
    expect(capture.mock.calls[0]?.[0]).toMatchObject({ message: 'Invalid JSON' });
    expect(JSON.stringify(errors.mock.calls)).not.toContain('private-name');
  });

  it('skips and logs the result of a command whose sender left while it was awaited', async () => {
    const sender = createSocketPair();
    const bystander = createSocketPair();
    let decide: (dispatch: CommandDispatch) => void = () => {
      throw new Error('dispatch not started');
    };
    const { gateway, traffic } = createGateway([sender.server, bystander.server], {
      dispatchCommand: (request) =>
        new Promise<CommandDispatch>((resolve) => {
          decide = () => resolve(createCommittedDispatch(request.commandId));
        }),
    });
    await gateway.accept(sender.server, 'user-a', 1000);
    await gateway.accept(bystander.server, 'user-b', 1000);
    const info = vi.spyOn(console, 'info');

    const handled = gateway.handleMessage(
      sender.server,
      JSON.stringify(
        createCommandFrame('werewolf', 'cmd-1', '1234', { type: 'room.seat.take', seat: 2 }, 2),
      ),
    );
    await tick();
    sender.server.close(1001, 'going_away');
    decide(createCommittedDispatch('cmd-1'));
    await handled;

    expect(infoLines(info)).toContainEqual(
      expect.objectContaining({
        msg: 'websocket peer already left; delivery skipped',
        messageType: 'COMMAND_RESULT',
        roomId: IDENTITY.roomId,
        gameType: 'werewolf',
        revision: 4,
        roomCode: '1234',
        userId: 'user-a',
      }),
    );
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/cmd-1|room\.seat/);
    expect(trafficIndexes(traffic)).not.toContain('websocket:COMMAND_RESULT');

    gateway.broadcastState(createRoomSnapshot(createState(), 5), 'room.seat.take');
    await waitFor('bystander STATE_UPDATE', () => bystander.messages.length === 1);
    expect(parseServerFrame(JSON.parse(bystander.messages[0]), WEREWOLF_STATE_CODEC)).toMatchObject(
      {
        type: 'STATE_UPDATE',
      },
    );
  });

  it('reports a failed reply and closes the open socket for resync without counting delivery', async () => {
    const socket = createSocketPair();
    const readRoomIdentity = vi.fn(() => IDENTITY);
    const { gateway, traffic } = createGateway([socket.server], {
      readSnapshot: () => createRoomSnapshot(createState(), 4),
      readRoomIdentity,
    });
    await gateway.accept(socket.server, 'user-a', 1000);
    const errors = vi.spyOn(console, 'error');
    const capture = vi.spyOn(Sentry, 'captureException');
    const failure = new TypeError('send failed');
    vi.spyOn(socket.server, 'send').mockImplementation(() => {
      throw failure;
    });

    await gateway.handleMessage(
      socket.server,
      JSON.stringify(createSyncFrame('werewolf', 'sync-1', 4)),
    );
    await waitFor('failed reply close', () => socket.closes.length === 1);
    expect(socket.closes).toEqual([{ code: 1011, reason: 'send_failed' }]);
    expect(infoLines(errors)).toContainEqual(
      expect.objectContaining({
        msg: 'websocket send failed',
        roomId: IDENTITY.roomId,
        revision: 4,
        roomCode: '1234',
        messageType: 'SYNC_RESULT',
      }),
    );
    expect(readRoomIdentity).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledOnce();
    expect(capture.mock.calls[0]?.[0]).toBe(failure);
    expect(trafficIndexes(traffic)).toEqual(['websocket:SYNC']);
  });

  it('reports the original dispatch exception once without serializing command data', async () => {
    const socket = createSocketPair();
    const failure = new Error('dispatch failed');
    const { gateway } = createGateway([socket.server], {
      dispatchCommand: async () => {
        throw failure;
      },
    });
    await gateway.accept(socket.server, 'user-a', 1000);
    const capture = vi.spyOn(Sentry, 'captureException');
    const errors = vi.spyOn(console, 'error');
    await gateway.handleMessage(
      socket.server,
      JSON.stringify(
        createCommandFrame(
          'werewolf',
          'cmd-1',
          '1234',
          { type: 'room.seat.take', profile: { displayName: 'private-name' } },
          null,
        ),
      ),
    );
    expect(capture).toHaveBeenCalledOnce();
    expect(capture.mock.calls[0]?.[0]).toBe(failure);
    expect(infoLines(errors)).toEqual([
      expect.objectContaining({
        roomId: IDENTITY.roomId,
        roomCode: '1234',
      }),
    ]);
    expect(JSON.stringify(errors.mock.calls)).not.toMatch(/private-name|user-a|cmd-1|room\.seat/);
  });

  it('does not classify encoding errors as socket failures', async () => {
    const socket = createSocketPair();
    const { gateway } = createGateway([socket.server]);
    await gateway.accept(socket.server, 'user-a', 1000);
    const snapshot = createRoomSnapshot(createState(), 5);
    expect(() => gateway.broadcastState(snapshot, '')).toThrow(/StateUpdateFrame/);
    expect(socket.server.readyState).toBe(WebSocket.OPEN);
    socket.client.close();
  });

  it('continues shared delivery after a recipient fails', async () => {
    const failed = createSocketPair();
    const healthy = createSocketPair();
    const { gateway, traffic } = createGateway([failed.server, healthy.server]);
    await gateway.accept(failed.server, 'user-a', 1000);
    await gateway.accept(healthy.server, 'user-b', 1000);
    vi.spyOn(failed.server, 'send').mockImplementation(() => {
      throw new TypeError('send failed');
    });
    expect(gateway.broadcastState(createRoomSnapshot(createState(), 5), 'room.seat.take')).toBe(1);
    await waitFor(
      'remaining recipient',
      () => healthy.messages.length === 1 && failed.closes.length === 1,
    );
    expect(failed.closes[0]?.code).toBe(1011);
    expect(parseServerFrame(JSON.parse(healthy.messages[0]), WEREWOLF_STATE_CODEC)).toMatchObject({
      type: 'STATE_UPDATE',
      snapshot: { revision: 5 },
    });
    const bytes = new TextEncoder().encode(healthy.messages[0]).byteLength;
    expect(traffic).toEqual([expect.objectContaining({ doubles: [bytes, 1, bytes] })]);
    healthy.client.close();
  });
});

describe('RoomGateway peer Close frame', () => {
  it('echoes a sendable code and reason', async () => {
    const socket = createSocketPair();
    const { gateway } = createGateway([socket.server]);
    await gateway.accept(socket.server, 'user-a', 1000);
    const close = vi.spyOn(socket.server, 'close');
    const info = vi.spyOn(console, 'info');

    gateway.handleClose(socket.server, 4001, 'bye', true);

    expect(close).toHaveBeenCalledExactlyOnceWith(4001, 'bye');
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/bye|creation-1/);
    expect(infoLines(info)).toContainEqual(
      expect.objectContaining({
        roomId: IDENTITY.roomId,
        userId: 'user-a',
        code: 4001,
        wasClean: true,
      }),
    );
  });

  it('answers a reserved code without one and leaves an abnormal closure alone', async () => {
    const socket = createSocketPair();
    const { gateway } = createGateway([socket.server]);
    await gateway.accept(socket.server, 'user-a', 1000);
    const close = vi.spyOn(socket.server, 'close');

    gateway.handleClose(socket.server, 1006, '', false);
    expect(close).not.toHaveBeenCalled();

    gateway.handleClose(socket.server, 1005, '', true);
    expect(close).toHaveBeenCalledExactlyOnceWith();
  });
});
