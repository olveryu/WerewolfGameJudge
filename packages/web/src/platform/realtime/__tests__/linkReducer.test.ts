import { REALTIME_CLOSE_CODE } from '@game-judge/game-engine/platform/realtime/closeCodes';
import {
  KEEPALIVE_INTERVAL_MS,
  KEEPALIVE_RESPONSE_TIMEOUT_MS,
} from '@game-judge/game-engine/platform/realtime/keepalive';

import {
  BACKOFF_CAP_MS,
  computeBackoffMs,
  createInitialContext,
  FAST_RESUME_MAX_HIDDEN_MS,
  type LinkContext,
  type LinkEffect,
  type LinkEvent,
  MIN_UPTIME_MS,
  reduceLink,
  SOCKET_OPEN_TIMEOUT_MS,
  SYNC_TIMEOUT_MS,
} from '@/platform/realtime/linkReducer';

const T0 = 1_000_000;
let requestCounter = 0;
const input = (nowMs = T0, random = () => 0.5) => ({
  nowMs,
  random,
  newRequestId: () => `req-${++requestCounter}`,
});

function initial(overrides?: Partial<{ online: boolean; visible: boolean }>): LinkContext {
  return createInitialContext({
    online: overrides?.online ?? true,
    visible: overrides?.visible ?? true,
    nowMs: T0,
  });
}

function run(context: LinkContext, events: readonly LinkEvent[], nowMs = T0) {
  let current = context;
  let effects: readonly LinkEffect[] = [];
  for (const event of events) {
    const transition = reduceLink(current, event, input(nowMs));
    current = transition.context;
    effects = transition.effects;
  }
  return { context: current, effects };
}

/** idle → connecting(gen 1) → syncing → live, returning the live context. */
function goLive(context = initial(), nowMs = T0): LinkContext {
  const { context: connecting } = run(context, [{ type: 'CONNECT' }], nowMs);
  const { context: syncing } = run(connecting, [{ type: 'SOCKET_OPEN', generation: 1 }], nowMs);
  const requestId = syncing.pendingSyncRequestId;
  if (requestId === null) throw new Error('expected a pending sync request');
  return run(syncing, [{ type: 'SYNC_RESULT', generation: 1, requestId }], nowMs).context;
}

beforeEach(() => {
  requestCounter = 0;
});

describe('computeBackoffMs', () => {
  it('is immediate for attempt 0 and full-jitter capped afterwards', () => {
    expect(computeBackoffMs(0, () => 0.99)).toBe(0);
    expect(computeBackoffMs(1, () => 0.5)).toBe(500);
    expect(computeBackoffMs(2, () => 0.5)).toBe(1_000);
    expect(computeBackoffMs(10, () => 0.999)).toBeLessThan(BACKOFF_CAP_MS);
    expect(computeBackoffMs(10, () => 0)).toBe(0);
  });
});

describe('linkReducer happy path', () => {
  it('CONNECT opens a socket immediately when visible and online', () => {
    const { context, effects } = run(initial(), [{ type: 'CONNECT' }]);
    expect(context.status).toEqual({ kind: 'connecting', attempt: 0 });
    expect(context.socketGeneration).toBe(1);
    expect(effects).toEqual([
      { type: 'DISARM_TIMER', kind: 'retry' },
      { type: 'OPEN_SOCKET', generation: 1 },
      { type: 'ARM_TIMER', kind: 'open', atMs: T0 + SOCKET_OPEN_TIMEOUT_MS },
    ]);
  });

  it('SOCKET_OPEN sends SYNC with the known revision and arms the sync deadline', () => {
    const connecting = run(initial(), [
      { type: 'CONNECT' },
      { type: 'REVISION', revision: 7 },
    ]).context;
    const { context, effects } = run(connecting, [{ type: 'SOCKET_OPEN', generation: 1 }]);
    expect(context.status).toEqual({ kind: 'syncing' });
    expect(effects).toContainEqual({
      type: 'SEND_SYNC',
      generation: 1,
      requestId: context.pendingSyncRequestId,
      knownRevision: 7,
    });
    expect(effects).toContainEqual({ type: 'ARM_TIMER', kind: 'sync', atMs: T0 + SYNC_TIMEOUT_MS });
  });

  it('a matching SYNC_RESULT goes live and arms ping; a mismatch is a protocol close', () => {
    const live = goLive();
    expect(live.status).toEqual({ kind: 'live' });
    expect(live.liveSinceMs).toBe(T0);

    const syncing = run(initial(), [
      { type: 'CONNECT' },
      { type: 'SOCKET_OPEN', generation: 1 },
    ]).context;
    const { context, effects } = run(syncing, [
      { type: 'SYNC_RESULT', generation: 1, requestId: 'someone-else' },
    ]);
    expect(context.status).toEqual({ kind: 'closed', reason: 'protocol' });
    expect(effects).toContainEqual({ type: 'CLOSE_SOCKET', generation: 1, code: 1002 });
  });

  it('ignores socket events from a superseded generation', () => {
    const live = goLive();
    const { context, effects } = run(live, [{ type: 'SOCKET_CLOSED', generation: 0, code: 1006 }]);
    expect(context).toBe(live);
    expect(effects).toEqual([]);
  });
});

describe('linkReducer keepalive', () => {
  const PING_AT = T0 + KEEPALIVE_INTERVAL_MS;

  const keepaliveRoundAt = (atMs: number): LinkEffect[] => [
    { type: 'SEND_PING', generation: 1 },
    { type: 'ARM_TIMER', kind: 'pong', atMs: atMs + KEEPALIVE_RESPONSE_TIMEOUT_MS },
    { type: 'ARM_TIMER', kind: 'ping', atMs: atMs + KEEPALIVE_INTERVAL_MS },
  ];

  it('a socket going live pings at once when visible and stays quiet when hidden', () => {
    const syncing = run(initial(), [{ type: 'CONNECT' }, { type: 'SOCKET_OPEN', generation: 1 }]);
    const syncResult: LinkEvent = {
      type: 'SYNC_RESULT',
      generation: 1,
      requestId: syncing.context.pendingSyncRequestId ?? '',
    };
    expect(run(syncing.context, [syncResult]).effects).toEqual([
      { type: 'DISARM_TIMER', kind: 'sync' },
      ...keepaliveRoundAt(T0),
    ]);

    const hidden = run(syncing.context, [{ type: 'ENV', online: true, visible: false }]);
    expect(run(hidden.context, [syncResult]).effects).not.toContainEqual({
      type: 'SEND_PING',
      generation: 1,
    });
  });

  it('the ping timer sends a ping, waits for the pong and schedules the next ping itself', () => {
    const pinged = run(goLive(), [{ type: 'TIMER', kind: 'ping' }], PING_AT);
    expect(pinged.effects).toEqual(keepaliveRoundAt(PING_AT));

    const dropped = run(pinged.context, [{ type: 'TIMER', kind: 'pong' }], T0 + 40_000);
    expect(dropped.effects).toContainEqual({ type: 'CLOSE_SOCKET', generation: 1, code: 1000 });
    expect(dropped.context.status.kind).toBe('waiting');
  });

  // The server reads a client's presence from its pings alone, so inbound frames prove the
  // path is alive (no more waiting for the pong) and never move the next ping.
  it.each([{ type: 'STATE_UPDATE' }, { type: 'INBOUND_FRAME' }, { type: 'PONG' }] as const)(
    'an inbound $type stops the pong wait and leaves the ping schedule alone',
    ({ type }) => {
      const { context } = run(goLive(), [{ type: 'TIMER', kind: 'ping' }], PING_AT);
      const { effects } = run(context, [{ type, generation: 1 }], PING_AT + 100);
      expect(effects).toEqual([{ type: 'DISARM_TIMER', kind: 'pong' }]);
    },
  );

  it('does not let a valid frame cross the sync barrier', () => {
    const connecting = run(initial(), [{ type: 'CONNECT' }]).context;
    const syncing = run(connecting, [{ type: 'SOCKET_OPEN', generation: 1 }]).context;

    const { context, effects } = run(syncing, [{ type: 'INBOUND_FRAME', generation: 1 }]);

    expect(context).toBe(syncing);
    expect(effects).toEqual([]);
  });
});

describe('linkReducer reconnection', () => {
  it('a drop before stable uptime increments attempt and backs off with jitter', () => {
    const live = goLive();
    const { context, effects } = run(
      live,
      [{ type: 'SOCKET_CLOSED', generation: 1, code: 1006 }],
      T0 + 1_000,
    );
    expect(context.attempt).toBe(1);
    expect(context.status).toEqual({
      kind: 'waiting',
      cause: 'backoff',
      attempt: 1,
      nextRetryAtMs: T0 + 1_000 + 500,
    });
    expect(effects).toContainEqual({ type: 'ARM_TIMER', kind: 'retry', atMs: T0 + 1_000 + 500 });
  });

  it('a drop after MIN_UPTIME restarts the attempt counter at 1', () => {
    let live = goLive();
    for (let i = 0; i < 3; i += 1) {
      const dropped = run(live, [
        { type: 'SOCKET_CLOSED', generation: live.socketGeneration, code: 1006 },
      ]);
      const reopened = run(dropped.context, [{ type: 'TIMER', kind: 'retry' }]);
      const opened = run(reopened.context, [
        { type: 'SOCKET_OPEN', generation: reopened.context.socketGeneration },
      ]);
      const requestId = opened.context.pendingSyncRequestId;
      if (requestId === null) throw new Error('expected sync');
      live = run(opened.context, [
        { type: 'SYNC_RESULT', generation: opened.context.socketGeneration, requestId },
      ]).context;
    }
    expect(live.attempt).toBe(3);

    const afterStable = run(
      live,
      [{ type: 'SOCKET_CLOSED', generation: live.socketGeneration, code: 1006 }],
      T0 + MIN_UPTIME_MS,
    );
    expect(afterStable.context.attempt).toBe(1);
  });

  it('retry timer opens a new socket generation; there is no attempt ceiling', () => {
    let context = goLive();
    for (let attempt = 1; attempt <= 40; attempt += 1) {
      context = run(context, [
        { type: 'SOCKET_CLOSED', generation: context.socketGeneration, code: 1006 },
      ]).context;
      expect(context.status.kind).toBe('waiting');
      context = run(context, [{ type: 'TIMER', kind: 'retry' }]).context;
      expect(context.status).toEqual({ kind: 'connecting', attempt });
    }
    expect(context.socketGeneration).toBe(41);
  });

  it('open and sync deadlines count as failed attempts', () => {
    const connecting = run(initial(), [{ type: 'CONNECT' }]).context;
    const openTimedOut = run(connecting, [{ type: 'TIMER', kind: 'open' }]);
    expect(openTimedOut.effects).toContainEqual({
      type: 'CLOSE_SOCKET',
      generation: 1,
      code: 1000,
    });
    expect(openTimedOut.context.attempt).toBe(1);

    const syncing = run(connecting, [{ type: 'SOCKET_OPEN', generation: 1 }]).context;
    const syncTimedOut = run(syncing, [{ type: 'TIMER', kind: 'sync' }]);
    expect(syncTimedOut.context.attempt).toBe(1);
    expect(syncTimedOut.context.pendingSyncRequestId).toBeNull();
  });

  it('RETRY_NOW resets the attempt counter and opens immediately; outside waiting it is a no-op', () => {
    const waiting = run(goLive(), [{ type: 'SOCKET_CLOSED', generation: 1, code: 1006 }]).context;
    const { context, effects } = run(waiting, [{ type: 'RETRY_NOW' }]);
    expect(context.status).toEqual({ kind: 'connecting', attempt: 0 });
    expect(effects).toContainEqual({ type: 'OPEN_SOCKET', generation: 2 });
    // The button press that lands after the retry timer already fired.
    const raced = run(context, [{ type: 'RETRY_NOW' }]);
    expect(raced.context).toBe(context);
    expect(raced.effects).toEqual([]);
  });
});

describe('linkReducer terminal closes', () => {
  it.each([
    [REALTIME_CLOSE_CODE.ROOM_DELETED, 'roomDeleted'],
    [REALTIME_CLOSE_CODE.ROOM_INSTANCE_MISMATCH, 'instanceMismatch'],
    [REALTIME_CLOSE_CODE.AUTH_REJECTED, 'authRejected'],
    [REALTIME_CLOSE_CODE.STATE_UNAVAILABLE, 'stateUnavailable'],
    [REALTIME_CLOSE_CODE.PROTOCOL_ERROR, 'protocol'],
  ])('close code %i ends the link with reason %s and ignores later events', (code, reason) => {
    const live = goLive();
    const { context, effects } = run(live, [{ type: 'SOCKET_CLOSED', generation: 1, code }]);
    expect(context.status).toEqual({ kind: 'closed', reason });
    expect(effects.filter((e) => e.type === 'ARM_TIMER')).toEqual([]);
    const after = run(context, [
      { type: 'ENV', online: true, visible: true },
      { type: 'TIMER', kind: 'retry' },
    ]);
    expect(after.context).toBe(context);
  });

  it('RATE_LIMITED (4004) is not terminal: the link backs off and retries', () => {
    const live = goLive();
    const { context, effects } = run(
      live,
      [{ type: 'SOCKET_CLOSED', generation: 1, code: REALTIME_CLOSE_CODE.RATE_LIMITED }],
      T0 + 1_000,
    );
    expect(context.status).toMatchObject({ kind: 'waiting', cause: 'backoff', attempt: 1 });
    expect(effects).toContainEqual({ type: 'ARM_TIMER', kind: 'retry', atMs: T0 + 1_000 + 500 });
  });

  it('CLOSE releases the link and closes the socket with 1000', () => {
    const { context, effects } = run(goLive(), [{ type: 'CLOSE' }]);
    expect(context.status).toEqual({ kind: 'closed', reason: 'released' });
    expect(effects).toContainEqual({ type: 'CLOSE_SOCKET', generation: 1, code: 1000 });
  });
});

describe('linkReducer environment gate', () => {
  it('CONNECT while hidden or offline waits without opening a socket', () => {
    const hidden = run(initial({ visible: false }), [{ type: 'CONNECT' }]);
    expect(hidden.context.status).toEqual({
      kind: 'waiting',
      cause: 'hidden',
      attempt: 0,
      nextRetryAtMs: null,
    });
    expect(hidden.effects.some((e) => e.type === 'OPEN_SOCKET')).toBe(false);

    const offline = run(initial({ online: false }), [{ type: 'CONNECT' }]);
    expect(offline.context.status).toMatchObject({ kind: 'waiting', cause: 'offline' });
  });

  it('becoming visible and online from waiting attempts immediately on attempt 0', () => {
    const waiting = run(initial({ visible: false }), [{ type: 'CONNECT' }]).context;
    const { context, effects } = run(waiting, [{ type: 'ENV', online: true, visible: true }]);
    expect(context.status).toEqual({ kind: 'connecting', attempt: 0 });
    expect(effects).toContainEqual({ type: 'OPEN_SOCKET', generation: 1 });
  });

  it('going offline during backoff cancels the retry timer and waits for the network', () => {
    const waiting = run(goLive(), [{ type: 'SOCKET_CLOSED', generation: 1, code: 1006 }]).context;
    const { context, effects } = run(waiting, [{ type: 'ENV', online: false, visible: true }]);
    expect(context.status).toEqual({
      kind: 'waiting',
      cause: 'offline',
      attempt: 1,
      nextRetryAtMs: null,
    });
    expect(effects).toEqual([{ type: 'DISARM_TIMER', kind: 'retry' }]);
    const online = run(context, [{ type: 'ENV', online: true, visible: true }]);
    expect(online.context.status).toMatchObject({ kind: 'waiting', cause: 'backoff', attempt: 1 });
  });

  it('going offline while live drops the socket at once; coming back online reconnects', () => {
    const live = goLive();
    const offline = run(live, [{ type: 'ENV', online: false, visible: true }], T0 + MIN_UPTIME_MS);
    expect(offline.effects).toContainEqual({ type: 'CLOSE_SOCKET', generation: 1, code: 1000 });
    expect(offline.context.status).toEqual({
      kind: 'waiting',
      cause: 'offline',
      attempt: 1,
      nextRetryAtMs: null,
    });
    // The socket's own close event for the dropped generation changes nothing further.
    const closed = run(offline.context, [{ type: 'SOCKET_CLOSED', generation: 1, code: 1006 }]);
    expect(closed.context).toBe(offline.context);

    const online = run(closed.context, [{ type: 'ENV', online: true, visible: true }]);
    expect(online.context.status).toMatchObject({ kind: 'waiting', cause: 'backoff', attempt: 1 });
    expect(online.effects).toContainEqual({ type: 'ARM_TIMER', kind: 'retry', atMs: T0 + 500 });
  });

  it('going offline while connecting or syncing fails the attempt instead of waiting for its timer', () => {
    const syncing = run(initial(), [
      { type: 'CONNECT' },
      { type: 'SOCKET_OPEN', generation: 1 },
    ]).context;
    const { context, effects } = run(syncing, [{ type: 'ENV', online: false, visible: true }]);
    expect(effects).toContainEqual({ type: 'CLOSE_SOCKET', generation: 1, code: 1000 });
    expect(effects).toContainEqual({ type: 'DISARM_TIMER', kind: 'sync' });
    expect(context.status).toMatchObject({ kind: 'waiting', cause: 'offline', attempt: 1 });
    expect(context.pendingSyncRequestId).toBeNull();
  });

  it('hiding while live pauses the keepalive; a short hide resyncs on the same socket', () => {
    const live = goLive();
    const hidden = run(live, [{ type: 'ENV', online: true, visible: false }], T0 + 1_000);
    expect(hidden.context.status).toEqual({ kind: 'live' });
    expect(hidden.effects).toEqual([
      { type: 'DISARM_TIMER', kind: 'ping' },
      { type: 'DISARM_TIMER', kind: 'pong' },
    ]);

    const resumed = run(
      hidden.context,
      [{ type: 'ENV', online: true, visible: true }],
      T0 + 1_000 + FAST_RESUME_MAX_HIDDEN_MS - 1,
    );
    expect(resumed.context.status).toEqual({ kind: 'syncing' });
    expect(resumed.context.socketGeneration).toBe(1);
    expect(resumed.effects).toContainEqual(
      expect.objectContaining({ type: 'SEND_SYNC', generation: 1 }),
    );
  });

  it('a long hide replaces the socket immediately with attempt 0', () => {
    const hidden = run(
      goLive(),
      [{ type: 'ENV', online: true, visible: false }],
      T0 + 1_000,
    ).context;
    const { context, effects } = run(
      hidden,
      [{ type: 'ENV', online: true, visible: true }],
      T0 + 1_000 + FAST_RESUME_MAX_HIDDEN_MS,
    );
    expect(context.status).toEqual({ kind: 'connecting', attempt: 0 });
    expect(effects).toContainEqual({ type: 'CLOSE_SOCKET', generation: 1, code: 1000 });
    expect(effects).toContainEqual({ type: 'OPEN_SOCKET', generation: 2 });
  });

  it('a ping timer firing while hidden does nothing', () => {
    const hidden = run(goLive(), [{ type: 'ENV', online: true, visible: false }]).context;
    expect(run(hidden, [{ type: 'TIMER', kind: 'ping' }]).effects).toEqual([]);
  });
});
