import { RoomCommandProtocolError } from '@game-judge/game-engine/platform/protocol/commandResult';
import { REALTIME_CLOSE_CODE } from '@game-judge/game-engine/platform/realtime/closeCodes';
import {
  KEEPALIVE_INTERVAL_MS,
  KEEPALIVE_REQUEST,
  KEEPALIVE_RESPONSE_TIMEOUT_MS,
} from '@game-judge/game-engine/platform/realtime/keepalive';
import { getRoomContract } from '@game-judge/game-engine/platform/realtime/protocol';
import { z } from 'zod';

import * as roomEvents from '@/platform/diagnostics/roomEvents';
import { COMMAND_SEND_WINDOW_MS } from '@/platform/realtime/CommandOutbox';
import { createOutboxStorage, type OutboxStorage } from '@/platform/realtime/outboxStorage';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';
import type { FakeWebSocket } from '@/test-utils/fakeWebSocket';
import {
  createMemoryTokenStorage,
  createUnsignedAccessToken,
  jsonResponse,
} from '@/test-utils/httpClient';
import {
  closeAllLinks,
  createLinkHarness,
  flush,
  IDENTITY,
  settle,
  snapshotAt,
  TEST_CODEC,
  testState,
} from '@/test-utils/roomLink';
import { realtimeLog } from '@/utils/logger';

/** Only the fields these tests assert on; the Worker schema validates the full body. */
const commandBodySchema = z.looseObject({ commandId: z.string(), command: z.unknown() });

afterEach(() => {
  closeAllLinks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function failingStorage(operation: 'remove' | 'set') {
  const storage = createMemoryTokenStorage();
  const outboxStorage = createOutboxStorage(storage, Date.now, (error) => {
    throw error;
  });
  const failure = new DOMException('Storage denied', 'SecurityError');
  const attempts = vi.spyOn(storage, operation).mockImplementation(() => {
    throw failure;
  });
  const report = vi.spyOn(realtimeLog, 'error');
  return { outboxStorage, attempts, failure, report };
}

function committedResult(commandId: string, revision: number) {
  return {
    kind: 'committed',
    commandId,
    snapshot: snapshotAt(revision),
    outcome: { kind: 'success' },
  } as const;
}

function commandFramesSent(socket: FakeWebSocket): { type?: string }[] {
  return (socket.sentFrames as { type?: string }[]).filter((frame) => frame.type === 'COMMAND');
}

/** The latest COMMAND frame the harness socket sent, validated like the old HTTP body. */
function commandFrameSent(socket: FakeWebSocket): { commandId: string; command: unknown } {
  const frame = commandFramesSent(socket).at(-1);
  if (frame === undefined) throw new Error('No COMMAND frame was sent');
  return commandBodySchema.parse(frame);
}

/** Answer the sent COMMAND with a decided committed result at `revision`. */
function answerCommitted(socket: FakeWebSocket, revision: number): string {
  const frame = commandFrameSent(socket);
  socket.serverSend({
    type: 'COMMAND_RESULT',
    commandId: frame.commandId,
    outcome: 'decided',
    result: committedResult(frame.commandId, revision),
  });
  return frame.commandId;
}

/** Answer the latest SYNC the socket sent, the way the server does for a client at `revision`. */
function answerSync(socket: FakeWebSocket, revision: number, outcome: 'current' | 'snapshot') {
  const sync = (socket.sentFrames as { type?: string; requestId?: string }[])
    .filter((frame) => frame.type === 'SYNC')
    .at(-1);
  if (sync?.requestId === undefined) throw new Error('No SYNC frame was sent');
  socket.serverSend(
    outcome === 'current'
      ? { type: 'SYNC_RESULT', requestId: sync.requestId, outcome, revision }
      : { type: 'SYNC_RESULT', requestId: sync.requestId, outcome, snapshot: snapshotAt(revision) },
  );
}

function captureRoomEvents() {
  return vi.spyOn(roomEvents, 'recordRoomEvent').mockImplementation(() => undefined);
}

it('derives sync, broadcasts and receipts from shared state using the active identity', async () => {
  const { link, sockets, goLive } = createLinkHarness({
    codec: roomViewDecoder(TEST_CODEC, (state, userId) => ({
      ...state,
      counter: userId === state.hostUserId ? state.counter * 10 : 0,
    })),
  });
  await goLive();
  expect(link.getSnapshot().room?.state.counter).toBe(10);
  const socket = sockets.latest();
  socket.serverSend({ type: 'STATE_UPDATE', commandType: null, snapshot: snapshotAt(2) });
  expect(link.getSnapshot().room?.state.counter).toBe(20);
  const pending = link.dispatch(
    { type: 'test.increment', amount: 1 },
    { controlledSeat: null, label: 'increment', durable: false },
  );
  answerCommitted(socket, 3);
  await pending;
  expect(link.getSnapshot().room?.state.counter).toBe(30);
  link.close();
  const connected = link.connect({ ...IDENTITY, userId: 'observer' }, new AbortController().signal);
  await flush();
  const next = sockets.latest();
  next.serverOpen();
  answerSync(next, 3, 'snapshot');
  await connected;
  expect(link.getSnapshot().room?.state.counter).toBe(0);
});

describe('RoomLink diagnostics', () => {
  const context = { roomCode: '1234', roomId: 'room-id-1234', gameType: 'werewolf' };

  it('records visibility and completed syncs, not broadcasts or private identity fields', async () => {
    const record = captureRoomEvents();
    const harness = createLinkHarness();
    await harness.goLive(3);
    const socket = harness.sockets.latest();
    socket.serverSend({
      type: 'STATE_UPDATE',
      snapshot: snapshotAt(4),
      commandType: 'test.increment',
    });
    harness.env.set({ visible: false });
    harness.env.set({ visible: true });
    answerSync(socket, 4, 'current');
    harness.link.close();

    expect(record.mock.calls).toEqual([
      [context, { type: 'room.link.changed', phase: 'connecting' }],
      [context, { type: 'room.link.changed', phase: 'syncing' }],
      [context, { type: 'room.sync.completed', revision: 3 }],
      [context, { type: 'room.link.changed', phase: 'live' }],
      [context, { type: 'room.visibility.changed', visible: false }],
      [context, { type: 'room.visibility.changed', visible: true }],
      [context, { type: 'room.link.changed', phase: 'syncing' }],
      [context, { type: 'room.sync.completed', revision: 4 }],
      [context, { type: 'room.link.changed', phase: 'live' }],
      [context, { type: 'room.link.changed', phase: 'closed' }],
    ]);
  });

  it('settles a shared intent once without logging the command or domain rejection reason', async () => {
    const harness = createLinkHarness();
    await harness.goLive();
    const record = captureRoomEvents();
    const submit = () =>
      harness.link.dispatch(
        { type: 'test.increment', amount: 42 },
        { controlledSeat: 1, label: 'private', durable: false },
      );
    const pending = Promise.all([submit(), submit()]);
    const socket = harness.sockets.latest();
    const { commandId } = commandFrameSent(socket);
    socket.serverSend({
      type: 'COMMAND_RESULT',
      commandId,
      outcome: 'decided',
      result: {
        ...committedResult(commandId, 2),
        outcome: { kind: 'domainRejected', reason: 'private' },
      },
    });
    await pending;
    const durationMs: unknown = expect.any(Number);
    expect(record.mock.calls).toEqual([
      [context, { type: 'room.command.sent', commandId }],
      [
        context,
        {
          type: 'room.command.settled',
          commandId,
          outcome: 'domainRejected',
          revision: 2,
          durationMs,
        },
      ],
    ]);
  });

  it('omits frequent traffic including restored sends and cancellation', async () => {
    const harness = createLinkHarness();
    const record = captureRoomEvents();
    for (const type of [
      'drawguess.stroke.add',
      'drawguess.reaction.send',
      'drawbluff.reaction.submit',
      'drawguess.guess.submit',
      'spotmatch.card.claim',
    ]) {
      harness.outboxStorage.save({
        roomCode: context.roomCode,
        roomId: context.roomId,
        userId: IDENTITY.userId,
        commandId: type,
        command: { type },
        controlledSeat: null,
        label: 'private',
        createdAtMs: Date.now(),
      });
    }
    await harness.goLive();
    expect(commandFramesSent(harness.sockets.latest())).toHaveLength(5);
    harness.link.close();
    expect(record.mock.calls.some(([, event]) => 'commandId' in event)).toBe(false);
  });
});

describe('RoomLink connect and sync', () => {
  it('opens a socket with the room locator and token, syncs, and resolves connect() when live', async () => {
    const harness = createLinkHarness();
    await harness.goLive(3);

    const socket = harness.sockets.latest();
    expect(socket.url).toMatch(/^wss:\/\/api\.test\/ws\?roomCode=1234&roomId=room-id-1234&token=/);
    expect(socket.sentFrames[0]).toMatchObject({ type: 'SYNC', knownRevision: null });
    const snapshot = harness.link.getSnapshot();
    expect(snapshot.status).toEqual({ kind: 'live' });
    expect(snapshot.room?.revision).toBe(3);
    expect(snapshot.epoch).toBe(1);
  });

  it('an unreachable refresh endpoint counts as one failed attempt and is retried', async () => {
    vi.useFakeTimers();
    const harness = createLinkHarness();
    harness.tokens.saveTokens(createUnsignedAccessToken('host-user', 1), 'r');
    harness.network.respond(() => jsonResponse(503, { reason: 'SERVER_ERROR' }));

    const connected = harness.link.connect(IDENTITY, new AbortController().signal);
    const rejection = connected.catch((error: unknown) => error);
    // The 503 body is read on a macrotask; advance fake time by 0 to settle it.
    await vi.advanceTimersByTimeAsync(0);
    expect(harness.sockets.sockets).toHaveLength(0);
    expect(harness.link.getSnapshot().status).toMatchObject({
      kind: 'waiting',
      cause: 'backoff',
      attempt: 1,
    });

    harness.network.respond(() =>
      jsonResponse(200, {
        access_token: createUnsignedAccessToken('host-user', Math.floor(Date.now() / 1000) + 3600),
        refresh_token: 'r2',
      }),
    );
    await vi.advanceTimersByTimeAsync(1_000);
    expect(harness.sockets.sockets).toHaveLength(1);
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'connecting', attempt: 1 });
    harness.link.close();
    await expect(rejection).resolves.toBeInstanceOf(Error);
  });

  it('applies broadcasts by revision rule: older ignored, equal must match, newer replaces', async () => {
    const harness = createLinkHarness();
    await harness.goLive(3);
    const socket = harness.sockets.latest();

    socket.serverSend({
      type: 'STATE_UPDATE',
      snapshot: snapshotAt(4),
      commandType: 'test.increment',
    });
    expect(harness.link.getSnapshot().room?.revision).toBe(4);
    expect(harness.link.getSnapshot().lastCommand).toEqual({ revision: 4, type: 'test.increment' });

    // A second socket-level revision regression is a protocol error at the channel.
    socket.serverSend({ type: 'STATE_UPDATE', snapshot: snapshotAt(4, 99), commandType: null });
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'closed', reason: 'protocol' });
    expect(harness.protocolErrors[0]?.message).toMatch(/did not advance/);
  });

  it('rejects a snapshot whose identity does not match the directory record', async () => {
    const harness = createLinkHarness();
    const connected = harness.link.connect(IDENTITY, new AbortController().signal);
    await flush();
    const socket = harness.sockets.latest();
    socket.serverOpen();
    const sync = socket.sentFrames[0] as { requestId: string };
    socket.serverSend({
      type: 'SYNC_RESULT',
      requestId: sync.requestId,
      outcome: 'snapshot',
      snapshot: {
        gameType: 'spotmatch',
        revision: 1,
        state: testState(0, 'impostor'),
      },
    });

    await expect(connected).rejects.toThrow('closed: protocol');
    expect(harness.protocolErrors[0]?.message).toMatch(/game type/);
  });

  it.each(['live', 'syncing'])(
    'rejects a stale SYNC_RESULT before publishing it while %s',
    async (phase) => {
      vi.useFakeTimers();
      const harness = createLinkHarness();
      await harness.goLive(5);
      const socket = harness.sockets.latest();
      const first = socket.sentFrames[0] as { requestId: string };
      if (phase === 'syncing') {
        harness.env.set({ visible: false });
        harness.env.set({ visible: true });
      }
      const seen: number[] = [];
      const unsubscribe = harness.link.subscribe(() => {
        const { room } = harness.link.getSnapshot();
        if (room !== null) seen.push(room.revision);
      });
      socket.serverSend({
        type: 'SYNC_RESULT',
        requestId: first.requestId,
        outcome: 'snapshot',
        snapshot: snapshotAt(9),
      });
      unsubscribe();
      expect(seen).toEqual([5]);
      expect(harness.link.getSnapshot()).toMatchObject({
        status: { kind: 'closed', reason: 'protocol' },
        room: { revision: 5 },
      });
      expect(harness.protocolErrors).toHaveLength(1);
      expect(socket.closedWith?.code).toBe(1002);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('publishes a matching snapshot before notifying subscribers that the link is live', async () => {
    const harness = createLinkHarness();
    await harness.goLive(5);
    harness.env.set({ visible: false });
    harness.env.set({ visible: true });
    const seen: Array<[string, number | undefined]> = [];
    const unsubscribe = harness.link.subscribe(() => {
      const { status, room } = harness.link.getSnapshot();
      seen.push([status.kind, room?.revision]);
    });
    answerSync(harness.sockets.latest(), 6, 'snapshot');
    unsubscribe();
    expect(seen).toEqual([
      ['syncing', 6],
      ['live', 6],
    ]);
  });

  it('a broadcast cannot change which revision a current reply may confirm', async () => {
    const harness = createLinkHarness();
    await harness.goLive(5);
    const socket = harness.sockets.latest();
    harness.env.set({ visible: false });
    harness.env.set({ visible: true });
    socket.serverSend({ type: 'STATE_UPDATE', snapshot: snapshotAt(6), commandType: null });
    expect(harness.link.getSnapshot()).toMatchObject({
      status: { kind: 'syncing' },
      room: { revision: 6 },
    });
    answerSync(socket, 6, 'current');
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'closed', reason: 'protocol' });
    expect(harness.protocolErrors).toHaveLength(1);
  });

  it('SYNC_RESULT current confirms the held revision after a fast resume', async () => {
    const harness = createLinkHarness();
    await harness.goLive(5);
    harness.env.set({ visible: false });
    harness.env.set({ visible: true });
    const socket = harness.sockets.latest();
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'syncing' });
    const sync = socket.sentFrames[1] as { requestId: string; knownRevision: number };
    expect(sync.knownRevision).toBe(5);

    socket.serverSend({
      type: 'SYNC_RESULT',
      requestId: sync.requestId,
      outcome: 'current',
      revision: 5,
    });
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'live' });
    expect(harness.sockets.sockets).toHaveLength(1);
  });
});

describe('RoomLink reconnection', () => {
  it('uses the bound game after reconnect and stops on a version mismatch', async () => {
    vi.useFakeTimers();
    const harness = createLinkHarness();
    await harness.goLive(5);
    const contract = getRoomContract(IDENTITY.room.gameType);
    expect(harness.sockets.latest().sentFrames[0]).toMatchObject({ type: 'SYNC', contract });
    harness.sockets.latest().serverClose(1006);
    harness.link.retryNow();
    await flush();
    const next = harness.sockets.latest();
    next.serverOpen();
    expect(next.sentFrames[0]).toMatchObject({ type: 'SYNC', knownRevision: 5, contract });
    answerSync(next, 5, 'current');
    void harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: 'increment', durable: false },
    );
    await flush();
    expect(next.sentFrames.at(-1)).toMatchObject({ type: 'COMMAND', contract });
    next.serverClose(1002, 'version_mismatch');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'closed', reason: 'protocol' });
    expect(harness.sockets.sockets).toHaveLength(2);
  });

  it('recovers the missed revision after a background disconnect without sending a command', async () => {
    vi.useFakeTimers();
    const harness = createLinkHarness();
    await harness.goLive(21);
    harness.env.set({ visible: false });
    harness.sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(harness.link.getSnapshot().status).toMatchObject({ kind: 'waiting', cause: 'hidden' });
    expect(harness.sockets.sockets).toHaveLength(1);
    harness.env.set({ visible: true });
    await vi.advanceTimersByTimeAsync(600);
    await flush();
    expect(harness.sockets.sockets).toHaveLength(2);
    const next = harness.sockets.latest();
    next.serverOpen();
    expect(harness.link.getSnapshot().room?.revision).toBe(21);
    expect(next.sentFrames[0]).toMatchObject({ type: 'SYNC', knownRevision: 21 });
    answerSync(next, 22, 'snapshot');
    expect(harness.link.getSnapshot()).toMatchObject({
      status: { kind: 'live' },
      room: { revision: 22 },
    });
    expect(next.sentFrames).not.toContainEqual(expect.objectContaining({ type: 'COMMAND' }));
  });

  it('a non-terminal close enters waiting with a countdown, then reopens on a new socket', async () => {
    vi.useFakeTimers();
    try {
      const harness = createLinkHarness();
      await harness.goLive();
      harness.sockets.latest().serverClose(1006);
      const waiting = harness.link.getSnapshot().status;
      expect(waiting).toMatchObject({ kind: 'waiting', cause: 'backoff', attempt: 1 });

      await vi.advanceTimersByTimeAsync(600);
      await flush();
      expect(harness.sockets.sockets).toHaveLength(2);
      expect(harness.link.getSnapshot().status).toEqual({ kind: 'connecting', attempt: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('retryNow() reconnects immediately from waiting and is a no-op otherwise', async () => {
    const harness = createLinkHarness();
    await harness.goLive();
    harness.link.retryNow();
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'live' });
    harness.sockets.latest().serverClose(1006);
    harness.link.retryNow();
    await flush();
    expect(harness.sockets.sockets).toHaveLength(2);
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'connecting', attempt: 0 });
    harness.link.close();
    expect(() => harness.link.retryNow()).not.toThrow();
  });

  it('a terminal close ends the link with its reason and does not reconnect', async () => {
    const harness = createLinkHarness();
    await harness.goLive();
    harness.sockets.latest().serverClose(REALTIME_CLOSE_CODE.ROOM_DELETED, 'room_deleted');
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'closed', reason: 'roomDeleted' });
    await flush();
    expect(harness.sockets.sockets).toHaveLength(1);
  });

  it('a terminal close of a vanished room instance drops its durable commands; other terminal closes keep them', async () => {
    for (const [code, kept] of [
      [REALTIME_CLOSE_CODE.ROOM_DELETED, 0],
      [REALTIME_CLOSE_CODE.ROOM_INSTANCE_MISMATCH, 0],
      [REALTIME_CLOSE_CODE.AUTH_REJECTED, 1],
      [REALTIME_CLOSE_CODE.STATE_UNAVAILABLE, 1],
      [REALTIME_CLOSE_CODE.PROTOCOL_ERROR, 1],
    ] as const) {
      const harness = createLinkHarness();
      await harness.goLive();
      void harness.link.dispatch(
        { type: 'test.increment', amount: 5 },
        { controlledSeat: null, label: '持久', durable: true },
      );
      await flush();
      expect(harness.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(1);
      harness.sockets.latest().serverClose(code, 'terminal');
      expect(harness.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(kept);
    }
  });

  it.each([REALTIME_CLOSE_CODE.ROOM_DELETED, REALTIME_CLOSE_CODE.ROOM_INSTANCE_MISMATCH])(
    'counts only successful removals after terminal %i',
    async (code) => {
      const backing = createMemoryTokenStorage();
      const outboxStorage = createOutboxStorage(backing, Date.now, vi.fn());
      const harness = createLinkHarness({ outboxStorage });
      const warn = vi.spyOn(realtimeLog, 'warn');
      for (const commandId of ['a', 'b', 'c', 'other-room', 'other-user']) {
        outboxStorage.save({
          roomCode: '1234',
          roomId: commandId === 'other-room' ? 'other' : 'room-id-1234',
          userId: commandId === 'other-user' ? 'other' : 'host-user',
          commandId,
          command: { type: 'test.increment', amount: commandId.charCodeAt(0) },
          controlledSeat: null,
          label: '持久',
          createdAtMs: Date.now(),
        });
      }
      await harness.goLive();
      const remove = backing.remove.bind(backing);
      const counts: number[] = [];
      vi.spyOn(backing, 'remove').mockImplementation((key) => {
        counts.push(harness.link.getSnapshot().pendingDurableCount);
        if (key.endsWith(':b')) throw new DOMException('Storage denied', 'SecurityError');
        remove(key);
      });
      harness.sockets.latest().serverClose(code, 'gone');
      expect(counts).toEqual([0, 0, 0]);
      expect(harness.outboxErrors).toHaveLength(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('discarded'),
        expect.objectContaining({ discarded: 2 }),
      );
      expect([...backing.values.keys()]).toEqual(
        ['b', 'other-room', 'other-user'].map((id) => `@room_command_outbox_v3:${id}`),
      );
    },
  );

  it('releases held commands and the send timer even if terminal discard fails', async () => {
    vi.useFakeTimers();
    const fault = failingStorage('remove');
    const harness = createLinkHarness(fault);
    const connected = harness.link.connect(IDENTITY, new AbortController().signal);
    await flush();
    const pending = [true, false].map((durable, amount) =>
      harness.link.dispatch(
        { type: 'test.increment', amount },
        { controlledSeat: null, label: `held-${amount}`, durable },
      ),
    );
    expect(harness.heldLabels.at(-1)).toEqual(['held-0', 'held-1']);
    const closed = expect(connected).rejects.toBeInstanceOf(Error);
    harness.sockets.latest().serverClose(REALTIME_CLOSE_CODE.ROOM_DELETED, 'gone');
    await closed;
    expect(harness.outboxErrors).toHaveLength(1);
    expect(String(harness.outboxErrors[0])).toContain('SecurityError');
    await expect(Promise.all(pending)).resolves.toMatchObject([
      { kind: 'cancelled' },
      { kind: 'cancelled' },
    ]);
    expect(harness.heldLabels.at(-1)).toEqual([]);
    expect(harness.link.getSnapshot().pendingDurableCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(fault.attempts).toHaveBeenCalledTimes(1);
    expect(fault.report).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('discard'),
      expect.objectContaining({ roomId: 'room-id-1234' }),
      harness.outboxErrors[0],
    );
  });

  it('close() releases the lease, aborts in-flight commands and lets another connect start', async () => {
    const harness = createLinkHarness();
    await harness.goLive();
    const pending = harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: '测试', durable: false },
    );
    await flush();
    harness.link.close();
    await expect(pending).resolves.toMatchObject({ kind: 'cancelled' });
    expect(harness.sockets.latest().closedWith?.code).toBe(1000);
    expect(harness.link.getSnapshot()).toMatchObject({
      status: { kind: 'idle' },
      identity: null,
      epoch: 1,
    });

    await harness.goLive();
    expect(harness.link.getSnapshot().epoch).toBe(2);
  });

  it('a start-up failure in connect() gives the lease back and leaves the link idle', async () => {
    let shouldFailRestore = true;
    const outboxStorage: OutboxStorage = {
      load: () => {
        if (shouldFailRestore) throw new Error('outbox load failed');
        return [];
      },
      save: () => undefined,
      remove: () => undefined,
      retireDuplicate: () => undefined,
      discard: () => 0,
    };
    const harness = createLinkHarness({ outboxStorage });
    await expect(harness.link.connect(IDENTITY, new AbortController().signal)).rejects.toThrow(
      'outbox load failed',
    );
    expect(harness.link.getSnapshot()).toMatchObject({ status: { kind: 'idle' }, identity: null });
    expect(harness.sockets.sockets).toHaveLength(0);

    // Not wedged: the same link and lease can be entered again.
    shouldFailRestore = false;
    await harness.goLive();
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'live' });
  });
});

describe('RoomLink commands', () => {
  it('a committed command converges its snapshot before the caller sees the outcome', async () => {
    const harness = createLinkHarness();
    await harness.goLive(1);
    const socket = harness.sockets.latest();
    const outcomePromise = harness.link.dispatch(
      { type: 'test.increment', amount: 2 },
      { controlledSeat: null, label: '测试', durable: false },
    );
    await flush();
    expect(commandFrameSent(socket).command).toEqual({ type: 'test.increment', amount: 2 });
    answerCommitted(socket, 2);

    const outcome = await outcomePromise;
    expect(outcome.kind).toBe('committed');
    expect(harness.link.getSnapshot().room?.revision).toBe(2);
  });

  it('shares one command ID between concurrent dispatches of the same intent', async () => {
    const harness = createLinkHarness();
    await harness.goLive();
    const socket = harness.sockets.latest();
    const aPromise = harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: 'a', durable: false },
    );
    const bPromise = harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: 'b', durable: false },
    );
    await flush();
    expect(commandFramesSent(socket)).toHaveLength(1);
    answerCommitted(socket, 2);

    const [a, b] = await Promise.all([aPromise, bPromise]);
    expect(a.commandId).toBe(b.commandId);
  });

  it('a durable command survives an undelivered attempt, is replayed on the next live socket and then settled', async () => {
    vi.useFakeTimers();
    try {
      const harness = createLinkHarness();
      await harness.goLive();
      const firstSocket = harness.sockets.latest();
      const record = captureRoomEvents();
      const taskId = crypto.randomUUID();
      const decision = harness.link.dispatch(
        { type: 'test.increment', amount: 5 },
        { controlledSeat: null, label: '持久', durable: true, taskId },
      );
      await flush();
      expect(commandFrameSent(firstSocket).commandId).toBe('cmd-1');
      expect(commandFrameSent(firstSocket)).not.toHaveProperty('taskId');
      expect(harness.link.getSnapshot().pendingDurableCount).toBe(1);
      expect(harness.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(1);

      // Drop the socket before the server answers: the in-flight send settles undelivered.
      firstSocket.serverClose(1006);
      await flush();
      await vi.advanceTimersByTimeAsync(600);
      await flush();
      const socket = harness.sockets.latest();
      socket.serverOpen();
      const sync = socket.sentFrames[0] as { requestId: string };
      socket.serverSend({
        type: 'SYNC_RESULT',
        requestId: sync.requestId,
        outcome: 'current',
        revision: 1,
      });
      await flush();

      // The replay sends the same commandId on the new socket.
      expect(commandFrameSent(socket).commandId).toBe('cmd-1');
      answerCommitted(socket, 2);
      await expect(decision).resolves.toMatchObject({ kind: 'committed', commandId: 'cmd-1' });
      expect(harness.link.getSnapshot().pendingDurableCount).toBe(0);
      expect(harness.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(0);
      expect([firstSocket, socket].flatMap(commandFramesSent)).toHaveLength(2);
      const durationMs: unknown = expect.any(Number);
      expect(
        record.mock.calls.map(([, event]) => event).filter((event) => 'commandId' in event),
      ).toEqual([
        { type: 'room.command.sent', commandId: 'cmd-1', taskId },
        { type: 'room.command.replayed', commandId: 'cmd-1', taskId },
        {
          type: 'room.command.settled',
          taskId,
          commandId: 'cmd-1',
          outcome: 'success',
          revision: 2,
          durationMs,
        },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a throttled result keeps a durable command for replay while a protocol error drops it', async () => {
    vi.useFakeTimers();
    try {
      const harness = createLinkHarness();
      await harness.goLive();
      const socket = harness.sockets.latest();

      const throttled = harness.link.dispatch(
        { type: 'test.increment', amount: 1 },
        { controlledSeat: null, label: '限流', durable: true },
      );
      await flush();
      const throttledId = commandFrameSent(socket).commandId;
      socket.serverSend({ type: 'COMMAND_RESULT', commandId: throttledId, outcome: 'throttled' });
      await vi.advanceTimersByTimeAsync(0);
      expect(harness.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(1);
      expect(harness.link.getSnapshot().pendingDurableCount).toBe(1);
      // First rung of the replay ladder: the same commandId goes out again.
      await vi.advanceTimersByTimeAsync(1_000);
      await flush();
      expect(commandFrameSent(socket).commandId).toBe('cmd-1');
      answerCommitted(socket, 2);
      await expect(throttled).resolves.toMatchObject({ kind: 'committed', commandId: 'cmd-1' });
      expect(harness.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(0);

      const forbidden = harness.link.dispatch(
        { type: 'test.increment', amount: 2 },
        { controlledSeat: null, label: '拒绝', durable: true },
      );
      const settled = forbidden.catch((error: unknown) => error);
      await flush();
      const forbiddenId = commandFrameSent(socket).commandId;
      socket.serverSend({
        type: 'COMMAND_RESULT',
        commandId: forbiddenId,
        outcome: 'decided',
        result: committedResult('cmd-other', 2),
      });
      await vi.advanceTimersByTimeAsync(0);
      await expect(settled).resolves.toBeInstanceOf(RoomCommandProtocolError);
      expect(harness.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(0);
      expect(harness.link.getSnapshot().pendingDurableCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a restored protocol failure by opaque identifiers without the original exception', async () => {
    const harness = createLinkHarness();
    const taskId = crypto.randomUUID();
    harness.outboxStorage.save({
      roomCode: '1234',
      roomId: 'room-id-1234',
      userId: 'host-user',
      commandId: 'restored',
      command: { type: 'test.increment', amount: 1 },
      controlledSeat: null,
      label: 'private-choice',
      createdAtMs: Date.now(),
      taskId,
    });
    const report = vi.spyOn(realtimeLog, 'error');
    await harness.goLive();
    await flush();
    harness.sockets.latest().serverSend({
      type: 'COMMAND_RESULT',
      commandId: 'restored',
      outcome: 'decided',
      result: committedResult('private-mismatch', 2),
    });
    await flush();
    expect(harness.outboxErrors).toEqual([new Error('Restored room command failed: protocol')]);
    expect(report).toHaveBeenCalledWith(
      'restored command failed',
      { commandId: 'restored', taskId, reason: 'protocol' },
      harness.outboxErrors[0],
    );
    expect(harness.link.getSnapshot().pendingDurableCount).toBe(0);
  });

  it('does not send or register a durable intent when its first save fails', async () => {
    vi.useFakeTimers();
    const fault = failingStorage('set');
    const harness = createLinkHarness(fault);
    await harness.goLive();
    const timers = vi.getTimerCount();
    expect(() =>
      harness.link.dispatch(
        { type: 'test.increment', amount: 1 },
        { controlledSeat: null, label: '持久', durable: true },
      ),
    ).toThrow(fault.failure);
    expect(vi.getTimerCount()).toBe(timers);
    expect(harness.link.getSnapshot().pendingDurableCount).toBe(0);
    expect(commandFramesSent(harness.sockets.latest())).toHaveLength(0);
  });

  it.each(['committed', 'rejected', 'protocol'] as const)(
    'preserves %s for every waiter when removal keeps throwing',
    async (kind) => {
      vi.useFakeTimers();
      const fault = failingStorage('remove');
      const harness = createLinkHarness(fault);
      await harness.goLive();
      const socket = harness.sockets.latest();
      const dispatch = () =>
        harness.link.dispatch(
          { type: 'test.increment', amount: 1 },
          { controlledSeat: null, label: '持久', durable: true },
        );
      const waiters = Promise.allSettled([dispatch(), dispatch()]);
      await flush();
      const { commandId } = commandFrameSent(socket);
      const result =
        kind === 'rejected'
          ? { kind, commandId, reason: 'TASK_EXPIRED' }
          : committedResult(kind === 'protocol' ? 'wrong-id' : commandId, 2);
      socket.serverSend({ type: 'COMMAND_RESULT', commandId, outcome: 'decided', result });
      await vi.advanceTimersByTimeAsync(0);
      expect(fault.attempts).toHaveBeenCalledTimes(1);
      expect(fault.report).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('remove'),
        { commandId },
        fault.failure,
      );
      expect(harness.outboxErrors).toEqual([fault.failure]);
      for (const settled of await waiters) {
        if (kind === 'protocol') {
          expect(settled.status).toBe('rejected');
          if (settled.status === 'rejected')
            expect(settled.reason).toBeInstanceOf(RoomCommandProtocolError);
        } else {
          expect(settled).toMatchObject({ status: 'fulfilled', value: result });
        }
      }
      expect(harness.link.getSnapshot().pendingDurableCount).toBe(0);
      expect(harness.link.getSnapshot().room?.revision).toBe(kind === 'committed' ? 2 : 1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(commandFramesSent(socket)).toHaveLength(1);
    },
  );

  it.each([false, true])(
    'replays a lost receipt after refresh without a waiter (remove fails: %s)',
    async (failRemoval) => {
      const record = captureRoomEvents();
      const first = createLinkHarness();
      await first.goLive();
      const taskId = crypto.randomUUID();
      const pending = first.link.dispatch(
        { type: 'test.increment', amount: 9 },
        { controlledSeat: null, label: '持久', durable: true, taskId },
      );
      await flush();
      const sent = commandFrameSent(first.sockets.latest());
      const receipt = committedResult(sent.commandId, 2);
      first.link.close();
      await expect(pending).resolves.toMatchObject({ kind: 'cancelled' });

      const failure = new Error('remove failed');
      const remove = vi.spyOn(first.outboxStorage, 'remove');
      if (failRemoval)
        remove.mockImplementation(() => {
          throw failure;
        });
      const report = vi.spyOn(realtimeLog, 'error');
      const second = createLinkHarness({ outboxStorage: first.outboxStorage });
      await second.goLive(2);
      await flush();
      const socket = second.sockets.latest();
      expect(commandFrameSent(socket)).toEqual(sent);
      expect(record).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          type: 'room.command.settled',
          commandId: sent.commandId,
          outcome: 'cancelled',
        }),
      );
      expect(record).toHaveBeenCalledWith(expect.anything(), {
        type: 'room.command.replayed',
        commandId: sent.commandId,
        taskId,
      });
      socket.serverSend({
        type: 'COMMAND_RESULT',
        commandId: sent.commandId,
        outcome: 'decided',
        result: receipt,
      });
      await settle();
      expect(second.link.getSnapshot().pendingDurableCount).toBe(0);
      expect(second.link.getSnapshot().room?.revision).toBe(2);
      expect(remove).toHaveBeenCalledExactlyOnceWith(sent.commandId);
      expect(second.outboxErrors).toEqual(failRemoval ? [failure] : []);
      if (failRemoval) {
        expect(report).toHaveBeenCalledExactlyOnceWith(
          expect.stringContaining('remove'),
          { commandId: sent.commandId },
          failure,
        );
      }
      expect(first.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(
        failRemoval ? 1 : 0,
      );
    },
  );

  it('restores tied intents by ID while another page still holds a retired choice before SYNC', async () => {
    vi.useFakeTimers();
    const delayed = createLinkHarness();
    const { outboxStorage } = delayed;
    const entry = {
      roomCode: IDENTITY.room.roomCode,
      roomId: IDENTITY.room.roomId,
      userId: IDENTITY.userId,
      controlledSeat: null,
      label: '选择题目',
      createdAtMs: Date.now(),
    };
    const choose = (word: string) => ({
      type: 'drawbluff.word.choose',
      gameSequence: 1,
      round: 1,
      word,
    });
    outboxStorage.save({ ...entry, commandId: 'b', command: choose('乙') });
    const connected = delayed.link.connect(IDENTITY, new AbortController().signal);
    await flush();
    const waiting = delayed.sockets.latest();
    waiting.serverOpen();
    expect(delayed.link.getSnapshot().pendingDurableCount).toBe(1);
    expect(commandFramesSent(waiting)).toEqual([]);
    outboxStorage.save({ ...entry, commandId: 'z', command: choose('甲') });
    outboxStorage.save({ ...entry, commandId: 'a', command: choose('乙') });
    const live = createLinkHarness({ outboxStorage });
    await live.goLive();
    await flush();
    expect(commandFramesSent(live.sockets.latest())).toMatchObject([
      { commandId: 'a', command: choose('乙') },
      { commandId: 'z', command: choose('甲') },
    ]);
    expect(
      outboxStorage.load(entry.roomId, entry.userId).map((record) => record.commandId),
    ).toEqual(['a', 'z']);
    answerSync(waiting, 3, 'snapshot');
    await connected;
    await flush();
    expect(commandFrameSent(waiting)).toMatchObject({ commandId: 'b', command: choose('乙') });
    const ready = { phase: 'ready', status: { kind: 'live' }, room: snapshotAt(3) };
    expect(delayed.link.getSnapshot()).toMatchObject({ ...ready, pendingDurableCount: 1 });
    expect(answerCommitted(waiting, 2)).toBe('b');
    await flush();
    expect(delayed.link.getSnapshot()).toMatchObject({ ...ready, pendingDurableCount: 0 });
    expect(delayed.link.getSnapshot().room).toEqual(snapshotAt(3));
    waiting.serverClose(1006);
    await vi.advanceTimersByTimeAsync(600);
    const resumed = delayed.sockets.latest();
    expect(resumed).not.toBe(waiting);
    resumed.serverOpen();
    answerSync(resumed, 3, 'current');
    await flush();
    expect(commandFramesSent(waiting)).toHaveLength(1);
    expect(commandFramesSent(resumed)).toEqual([]);
    expect(delayed.link.getSnapshot()).toMatchObject({ ...ready, pendingDurableCount: 0 });
  });

  it.each([
    [0, true],
    [1000, true],
    [1000, false],
  ] as const)(
    'never promotes an undeletable duplicate after reload (gap %i, decided %s)',
    async (gap, decided) => {
      const backing = createMemoryTokenStorage();
      const report = vi.fn();
      let now = Date.now();
      const open = () =>
        createLinkHarness({
          outboxStorage: createOutboxStorage(backing, () => now, report),
        });
      const first = open();
      for (const commandId of ['b', 'a', 'c']) {
        first.outboxStorage.save({
          roomCode: '1234',
          roomId: 'room-id-1234',
          userId: 'host-user',
          commandId,
          command: { type: 'test.increment', amount: commandId === 'c' ? 2 : 1 },
          controlledSeat: null,
          label: '持久',
          createdAtMs: commandId === 'a' ? now - gap : now,
        });
      }
      const remove = backing.remove.bind(backing);
      const fault = vi.spyOn(backing, 'remove').mockImplementation((key) => {
        if (key.endsWith(':b')) throw new Error('remove denied');
        remove(key);
      });
      await first.goLive();
      await flush();
      const socket = first.sockets.latest();
      expect(
        commandFramesSent(socket).map((frame) => commandBodySchema.parse(frame).commandId),
      ).toEqual(['a', 'c']);
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(Error));
      expect(String(report.mock.calls[0]?.[0])).toContain('remove duplicate');
      for (const commandId of decided ? ['a', 'c'] : ['c']) {
        socket.serverSend({
          type: 'COMMAND_RESULT',
          commandId,
          outcome: 'decided',
          result: committedResult(commandId, commandId === 'a' ? 2 : 3),
        });
      }
      await settle();
      expect(first.link.getSnapshot().pendingDurableCount).toBe(decided ? 0 : 1);
      expect([...backing.values.keys()]).toEqual(
        decided
          ? ['@room_command_outbox_v3:b']
          : ['@room_command_outbox_v3:b', '@room_command_outbox_v3:a'],
      );
      closeAllLinks();
      if (!decided) now += 86_400_000;
      const second = open();
      await second.goLive();
      await flush();
      expect(commandFramesSent(second.sockets.latest())).toEqual([]);
      expect(second.link.getSnapshot().pendingDurableCount).toBe(0);
      fault.mockRestore();
      expect(second.outboxStorage.load('room-id-1234', 'host-user')).toEqual([]);
      expect(backing.values.size).toBe(0);
    },
  );

  it.each(['write', 'read', 'changed', 'gone'] as const)(
    'rechecks the duplicate before retirement: %s',
    async (mode) => {
      const backing = createMemoryTokenStorage();
      const report = vi.fn();
      const outboxStorage = createOutboxStorage(backing, Date.now, report);
      const harness = createLinkHarness({ outboxStorage });
      const entry = {
        roomCode: '1234',
        roomId: 'room-id-1234',
        userId: 'host-user',
        command: { type: 'test.increment', amount: 1 },
        controlledSeat: null,
        label: 'test',
        createdAtMs: Date.now(),
      };
      for (const commandId of ['a', 'b']) outboxStorage.save({ ...entry, commandId });
      const key = '@room_command_outbox_v3:b';
      const changed = JSON.stringify({ ...entry, commandId: 'b', userId: 'other' });
      const original = backing.getString(key);
      const write = vi.spyOn(backing, 'set').mockImplementation(() => {
        throw new Error('private payload');
      });
      const fault = vi.spyOn(backing, 'remove').mockImplementationOnce(() => {
        if (mode === 'gone') backing.values.delete(key);
        if (mode === 'changed') backing.values.set(key, changed);
        if (mode === 'read')
          vi.spyOn(backing, 'getString').mockImplementationOnce(() => {
            throw new Error('private payload');
          });
        throw new Error('private payload');
      });
      if (mode !== 'gone') {
        await expect(harness.link.connect(IDENTITY, new AbortController().signal)).rejects.toThrow(
          /duplicate/i,
        );
        expect(harness.link.getSnapshot()).toMatchObject({
          status: { kind: 'idle' },
          pendingDurableCount: 0,
        });
        expect(harness.sockets.sockets).toHaveLength(0);
        expect(report).toHaveBeenCalledTimes(2);
        expect(report.mock.calls.flat().join()).not.toContain('private payload');
        expect(backing.getString(key)).toBe(mode === 'changed' ? changed : original);
      }
      if (mode !== 'write') expect(write).not.toHaveBeenCalled();
      if (mode !== 'gone') {
        fault.mockRestore();
        write.mockRestore();
      }
      await harness.goLive();
      await flush();
      expect(commandFramesSent(harness.sockets.latest())).toMatchObject([{ commandId: 'a' }]);
      expect(backing.getString(key)).toBe(mode === 'changed' ? changed : undefined);
      if (mode === 'gone') expect(write).not.toHaveBeenCalled();
    },
  );

  it('enters live with only the valid command despite undeletable scan debris', async () => {
    const backing = createMemoryTokenStorage();
    const report = vi.fn();
    const outboxStorage = createOutboxStorage(backing, Date.now, report);
    const harness = createLinkHarness({ outboxStorage });
    const entry = {
      roomCode: '1234',
      roomId: 'room-id-1234',
      userId: 'host-user',
      command: { type: 'test' },
      controlledSeat: null,
      label: 'test',
    };
    outboxStorage.save({ ...entry, commandId: 'ok', createdAtMs: Date.now() });
    outboxStorage.save({ ...entry, commandId: 'old', createdAtMs: 0 });
    backing.set('@room_command_outbox_v3:bad', 'private payload');
    vi.spyOn(backing, 'remove').mockImplementation(() => {
      throw new Error('denied');
    });
    await harness.goLive();
    await flush();
    expect(commandFramesSent(harness.sockets.latest())).toMatchObject([{ commandId: 'ok' }]);
    expect(report).toHaveBeenCalledTimes(3);
  });

  it('fails before opening a socket for an inconsistent room code', async () => {
    const harness = createLinkHarness();
    harness.outboxStorage.save({
      roomCode: '9999',
      roomId: 'room-id-1234',
      userId: 'host-user',
      commandId: 'wrong',
      command: { type: 'test' },
      controlledSeat: null,
      label: 'test',
      createdAtMs: Date.now(),
    });
    await expect(harness.link.connect(IDENTITY, new AbortController().signal)).rejects.toThrow(
      'roomCode',
    );
    expect(harness.sockets.sockets).toHaveLength(0);
  });

  it('two records of one intent, left by two tabs, restore as one intent instead of locking the room', async () => {
    const harness = createLinkHarness();
    const command = { type: 'test.increment', amount: 4 };
    for (const [commandId, createdAtMs] of [
      ['tab-a-cmd', Date.now() - 2_000],
      ['tab-b-cmd', Date.now() - 1_000],
    ] as const) {
      harness.outboxStorage.save({
        roomCode: '1234',
        roomId: 'room-id-1234',
        userId: 'host-user',
        commandId,
        command,
        controlledSeat: null,
        label: '持久',
        createdAtMs,
      });
    }

    await harness.goLive();
    await flush();
    const socket = harness.sockets.latest();
    expect(commandFrameSent(socket).commandId).toBe('tab-a-cmd');
    answerCommitted(socket, 2);
    await settle();
    expect(harness.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(0);
    expect(harness.link.getSnapshot().pendingDurableCount).toBe(0);
  });

  it('rejects a durable command the gateway would refuse before persisting or sending it', async () => {
    const harness = createLinkHarness();
    await harness.goLive();
    const socket = harness.sockets.latest();
    const sentBefore = socket.sent.length;

    expect(() =>
      harness.link.dispatch(
        // @ts-expect-error a game command always carries a type
        {},
        { controlledSeat: null, label: '坏命令', durable: true },
      ),
    ).toThrow();
    expect(harness.outboxStorage.load('room-id-1234', 'host-user')).toHaveLength(0);
    expect(socket.sent).toHaveLength(sentBefore);
  });

  it('an unavailable result is unavailable, a throttled result is undelivered, a mismatched result throws to the caller', async () => {
    const harness = createLinkHarness();
    await harness.goLive();
    const record = captureRoomEvents();
    const socket = harness.sockets.latest();

    const unavailable = harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: 'x', durable: false },
    );
    await flush();
    socket.serverSend({
      type: 'COMMAND_RESULT',
      commandId: commandFrameSent(socket).commandId,
      outcome: 'unavailable',
    });
    await expect(unavailable).resolves.toMatchObject({ kind: 'unavailable' });

    const throttled = harness.link.dispatch(
      { type: 'test.increment', amount: 2 },
      { controlledSeat: null, label: 'x', durable: false },
    );
    await flush();
    socket.serverSend({
      type: 'COMMAND_RESULT',
      commandId: commandFrameSent(socket).commandId,
      outcome: 'throttled',
    });
    await expect(throttled).resolves.toEqual({
      kind: 'undelivered',
      commandId: 'cmd-2',
      cause: 'throttled',
    });
    expect(record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: 'room.command.settled',
        commandId: 'cmd-2',
        outcome: 'undelivered',
      }),
    );

    const mismatched = harness.link.dispatch(
      { type: 'test.increment', amount: 3 },
      { controlledSeat: null, label: 'x', durable: false },
    );
    await flush();
    socket.serverSend({
      type: 'COMMAND_RESULT',
      commandId: commandFrameSent(socket).commandId,
      outcome: 'decided',
      result: committedResult('cmd-other', 2),
    });
    await expect(mismatched).rejects.toBeInstanceOf(RoomCommandProtocolError);
  });

  it('a late response for a previous epoch is reported as cancelled and never applied', async () => {
    const harness = createLinkHarness();
    await harness.goLive(1);
    const pending = harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: 'x', durable: false },
    );
    await flush();
    harness.link.close();
    await expect(pending).resolves.toMatchObject({ kind: 'cancelled' });
    await harness.goLive(1);
    expect(harness.link.getSnapshot().room?.revision).toBe(1);
    // The late result arrives on the new epoch's socket: unknown command, ignored.
    harness.sockets.latest().serverSend({
      type: 'COMMAND_RESULT',
      commandId: 'cmd-1',
      outcome: 'decided',
      result: committedResult('cmd-1', 9),
    });
    await flush();
    expect(harness.link.getSnapshot().room?.revision).toBe(1);
    expect(harness.protocolErrors).toHaveLength(0);
  });

  it('a command dispatched during a foreground resync is sent once the link is live again', async () => {
    const harness = createLinkHarness();
    await harness.goLive(5);
    const socket = harness.sockets.latest();
    harness.env.set({ visible: false });
    harness.env.set({ visible: true });
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'syncing' });

    const outcome = harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: 'x', durable: false },
    );
    await flush();
    expect(commandFramesSent(socket)).toHaveLength(0);
    expect(harness.heldLabels).toEqual([['x']]);

    answerSync(socket, 5, 'current');
    await flush();
    expect(commandFrameSent(socket).commandId).toBe('cmd-1');
    expect(harness.heldLabels).toEqual([['x'], []]);
    answerCommitted(socket, 6);
    await expect(outcome).resolves.toMatchObject({ kind: 'committed', commandId: 'cmd-1' });
    expect(harness.sockets.sockets).toHaveLength(1);
  });

  it('a command in flight across a foreground resync is answered on the same socket', async () => {
    const harness = createLinkHarness();
    await harness.goLive(5);
    const socket = harness.sockets.latest();
    const outcome = harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: 'x', durable: false },
    );
    await flush();
    harness.env.set({ visible: false });
    harness.env.set({ visible: true });
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'syncing' });

    // The server took the command before the SYNC, so the sync answers with the new revision.
    answerCommitted(socket, 6);
    answerSync(socket, 6, 'snapshot');
    await expect(outcome).resolves.toMatchObject({ kind: 'committed', commandId: 'cmd-1' });
    expect(harness.link.getSnapshot()).toMatchObject({ status: { kind: 'live' } });
    expect(harness.link.getSnapshot().room?.revision).toBe(6);
    expect(commandFramesSent(socket)).toHaveLength(1);
    expect(harness.heldLabels).toEqual([]);
    expect(harness.protocolErrors).toHaveLength(0);
  });

  it('a non-durable command in flight when the socket drops is sent again on the next live socket', async () => {
    vi.useFakeTimers();
    try {
      const harness = createLinkHarness();
      await harness.goLive();
      const firstSocket = harness.sockets.latest();
      const outcome = harness.link.dispatch(
        { type: 'test.increment', amount: 1 },
        { controlledSeat: null, label: 'x', durable: false },
      );
      await flush();
      expect(commandFrameSent(firstSocket).commandId).toBe('cmd-1');

      firstSocket.serverClose(1006);
      await flush();
      await vi.advanceTimersByTimeAsync(600);
      await flush();
      const socket = harness.sockets.latest();
      socket.serverOpen();
      answerSync(socket, 1, 'current');
      await flush();

      // The same commandId: the server's receipt answers it with its first decision.
      expect(commandFrameSent(socket).commandId).toBe('cmd-1');
      answerCommitted(socket, 2);
      await expect(outcome).resolves.toMatchObject({ kind: 'committed', commandId: 'cmd-1' });
      expect([firstSocket, socket].flatMap(commandFramesSent)).toHaveLength(2);
      expect(harness.link.getSnapshot().pendingDurableCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a non-durable command is undelivered when no socket is live within its send window', async () => {
    vi.useFakeTimers();
    try {
      const harness = createLinkHarness();
      const connected = harness.link.connect(IDENTITY, new AbortController().signal);
      await flush();
      const outcome = harness.link.dispatch(
        { type: 'test.increment', amount: 1 },
        { controlledSeat: null, label: 'x', durable: false },
      );
      let settled = false;
      void outcome.then(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(COMMAND_SEND_WINDOW_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(outcome).resolves.toEqual({
        kind: 'undelivered',
        commandId: 'cmd-1',
        cause: 'network',
      });
      expect(harness.sockets.sockets.flatMap(commandFramesSent)).toHaveLength(0);
      expect(harness.heldLabels).toEqual([['x'], []]);
      harness.link.close();
      await expect(connected).rejects.toBeInstanceOf(Error);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a durable command waiting for its replay step is held only while the link is not live', async () => {
    vi.useFakeTimers();
    try {
      const harness = createLinkHarness();
      await harness.goLive();
      const socket = harness.sockets.latest();
      const decision = harness.link.dispatch(
        { type: 'test.increment', amount: 1 },
        { controlledSeat: null, label: '限流', durable: true },
      );
      await flush();
      socket.serverSend({
        type: 'COMMAND_RESULT',
        commandId: commandFrameSent(socket).commandId,
        outcome: 'throttled',
      });
      await flush();
      expect(harness.heldLabels).toEqual([]);

      // A foreground resync on the same socket: held while syncing, on its ladder again once live.
      harness.env.set({ visible: false });
      harness.env.set({ visible: true });
      expect(harness.heldLabels).toEqual([['限流']]);
      answerSync(socket, 1, 'current');
      await flush();
      expect(harness.heldLabels).toEqual([['限流'], []]);
      expect(commandFramesSent(socket)).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(1_000);
      await flush();
      expect(commandFramesSent(socket)).toHaveLength(2);
      answerCommitted(socket, 2);
      await expect(decision).resolves.toMatchObject({ kind: 'committed', commandId: 'cmd-1' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('closing the link empties the held commands', async () => {
    const harness = createLinkHarness();
    const connected = harness.link.connect(IDENTITY, new AbortController().signal);
    await flush();
    const outcome = harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: '持久', durable: true },
    );
    expect(harness.heldLabels).toEqual([['持久']]);

    harness.link.close();
    await expect(outcome).resolves.toMatchObject({ kind: 'cancelled' });
    await expect(connected).rejects.toBeInstanceOf(Error);
    expect(harness.heldLabels).toEqual([['持久'], []]);
  });

  it('a command with no answer times out after 12 seconds', async () => {
    vi.useFakeTimers();
    try {
      const harness = createLinkHarness();
      await harness.goLive();
      const pending = harness.link.dispatch(
        { type: 'test.increment', amount: 1 },
        { controlledSeat: null, label: 'x', durable: false },
      );
      await flush();
      await vi.advanceTimersByTimeAsync(12_000);
      await expect(pending).resolves.toEqual({
        kind: 'undelivered',
        commandId: 'cmd-1',
        cause: 'timeout',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a late COMMAND_RESULT for a timed-out command is ignored', async () => {
    vi.useFakeTimers();
    try {
      const harness = createLinkHarness();
      await harness.goLive();
      const socket = harness.sockets.latest();
      const pending = harness.link.dispatch(
        { type: 'test.increment', amount: 1 },
        { controlledSeat: null, label: 'x', durable: false },
      );
      await flush();
      await vi.advanceTimersByTimeAsync(12_000);
      await expect(pending).resolves.toEqual({
        kind: 'undelivered',
        commandId: 'cmd-1',
        cause: 'timeout',
      });
      socket.serverSend({
        type: 'COMMAND_RESULT',
        commandId: 'cmd-1',
        outcome: 'decided',
        result: committedResult('cmd-1', 9),
      });
      await flush();
      expect(harness.link.getSnapshot().status).toEqual({ kind: 'live' });
      expect(harness.link.getSnapshot().room?.revision).toBe(1);
      expect(harness.protocolErrors).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RoomLink keepalive', () => {
  /** Advance to the next keepalive round so a response deadline is armed. */
  async function awaitKeepaliveResponse(harness: ReturnType<typeof createLinkHarness>) {
    const socket = harness.sockets.latest();
    const keepalivesBefore = socket.sent.filter((text) => text === KEEPALIVE_REQUEST).length;
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS);
    expect(socket.sent.filter((text) => text === KEEPALIVE_REQUEST)).toHaveLength(
      keepalivesBefore + 1,
    );
    return socket;
  }

  it('a missing keepalive response reconnects', async () => {
    vi.useFakeTimers();
    const harness = createLinkHarness();
    await harness.goLive();
    await awaitKeepaliveResponse(harness);
    await vi.advanceTimersByTimeAsync(KEEPALIVE_RESPONSE_TIMEOUT_MS);
    expect(harness.link.getSnapshot().status.kind).not.toBe('live');
  });

  it('an INBOX_HINT while awaiting the keepalive response proves the socket alive', async () => {
    vi.useFakeTimers();
    const harness = createLinkHarness();
    await harness.goLive();
    const socket = await awaitKeepaliveResponse(harness);
    socket.serverSend({ type: 'INBOX_HINT' });
    await vi.advanceTimersByTimeAsync(KEEPALIVE_RESPONSE_TIMEOUT_MS);
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'live' });
    expect(harness.sockets.sockets).toHaveLength(1);
  });

  it('a COMMAND_RESULT while awaiting the keepalive response proves the socket alive', async () => {
    vi.useFakeTimers();
    const harness = createLinkHarness();
    await harness.goLive();
    const socket = await awaitKeepaliveResponse(harness);
    const pending = harness.link.dispatch(
      { type: 'test.increment', amount: 1 },
      { controlledSeat: null, label: 'x', durable: false },
    );
    await flush();
    answerCommitted(socket, 2);
    await expect(pending).resolves.toMatchObject({ kind: 'committed' });
    await vi.advanceTimersByTimeAsync(KEEPALIVE_RESPONSE_TIMEOUT_MS);
    expect(harness.link.getSnapshot().status).toEqual({ kind: 'live' });
    expect(harness.sockets.sockets).toHaveLength(1);
  });
});

describe('RoomLink inbox wakes', () => {
  it('wakes the inbox on live and on INBOX_HINT', async () => {
    const harness = createLinkHarness();
    await harness.goLive();
    expect(harness.inboxWakes).toEqual(['live']);
    const socket = harness.sockets.latest();
    socket.serverSend({ type: 'INBOX_HINT' });
    expect(harness.inboxWakes).toEqual(['live', 'hint']);
  });
});
