import {
  buildEntries,
  headline,
  isAnomaly,
  leadRow,
  placeEntries,
  readSourcePages,
  type RoomCheckpoint,
  type RoomDiagnosticsPage,
  type RoomSourceReading,
} from '@/features/admin/model/roomDiagnostics';

const ROOM_A = 'a'.repeat(64);
const ROOM_B = 'b'.repeat(64);

function row(event: RoomCheckpoint['event'], facts: Partial<RoomCheckpoint> = {}): RoomCheckpoint {
  return { time: 1_000, event, roomId: ROOM_A, ...facts };
}

function reading(events: RoomCheckpoint[]): RoomSourceReading {
  const sorted = events.toSorted((a, b) => b.time - a.time);
  return { status: 'ok', events: sorted, hasMore: false, readFrom: sorted.at(-1)?.time ?? 0 };
}

const EMPTY = reading([]);

describe('isAnomaly', () => {
  it.each<[string, RoomCheckpoint]>([
    ['an abnormal close (1006)', row('room.socket.closed', { code: 1006 })],
    ['an action blocked by being offline', row('room.action.blocked', { reason: 'offline' })],
    ['a replayed command', row('room.command.replayed')],
    ['a throttled command', row('room.command.throttled')],
    ['an unavailable command', row('room.command.unavailable')],
    [
      'a link lost to the network',
      row('room.link.changed', { phase: 'waiting', cause: 'network' }),
    ],
    ['a link timeout', row('room.link.changed', { phase: 'connecting', cause: 'timeout' })],
    [
      'a link closed by the server',
      row('room.link.changed', { phase: 'waiting', cause: 'server' }),
    ],
    ['a throttled link', row('room.link.changed', { phase: 'waiting', cause: 'throttled' })],
    ['a rejected command', row('room.command.settled', { outcome: 'rejected' })],
    ['an undelivered command', row('room.command.settled', { outcome: 'undelivered' })],
    ['a protocol error', row('room.command.settled', { outcome: 'protocolError' })],
    ['a server conflict', row('room.command.decided', { outcome: 'conflict' })],
    ['an unavailable outcome', row('room.command.decided', { outcome: 'unavailable' })],
  ])('counts %s', (_, checkpoint) => {
    expect(isAnomaly(checkpoint)).toBe(true);
  });

  it.each<[string, RoomCheckpoint]>([
    ['a command a game rule refused', row('room.command.settled', { outcome: 'domainRejected' })],
    [
      'a rule refusal decided by the server',
      row('room.command.decided', { outcome: 'domainRejected' }),
    ],
    ['a cancelled command', row('room.command.settled', { outcome: 'cancelled' })],
    ['a normal close', row('room.socket.closed', { code: 1000 })],
    ['an action blocked by narration', row('room.action.blocked', { reason: 'narration' })],
    ['going to the background', row('room.link.changed', { phase: 'waiting', cause: 'hidden' })],
    ['a device going offline', row('room.link.changed', { phase: 'waiting', cause: 'offline' })],
    ['a reconnect backoff', row('room.link.changed', { phase: 'connecting', cause: 'backoff' })],
    ['a successful command', row('room.command.settled', { outcome: 'success' })],
    ['a delivery', row('room.state.delivery', { delivered: 7 })],
  ])('does not count %s', (_, checkpoint) => {
    expect(isAnomaly(checkpoint)).toBe(false);
  });
});

describe('headline', () => {
  it('distinguishes a foreground stall from a visibility pause and a confirmed recovery', () => {
    const stalled = row('room.audio.stalled', { audioBatchId: 7, audioStage: 'starting' });
    expect(headline(stalled)).toBe('播报 #7 启动停滞');
    expect(isAnomaly(stalled)).toBe(true);
    expect(isAnomaly(row('room.audio.interrupted'))).toBe(false);
    expect(isAnomaly(row('room.audio.recovered'))).toBe(false);
  });
  it('names the fact that matters, in Chinese, and keeps an unknown code as recorded', () => {
    expect(headline(row('room.link.changed', { phase: 'waiting', cause: 'network' }))).toBe(
      '连接：等待重连（网络断开）',
    );
    expect(headline(row('room.link.changed', { phase: 'drifting' }))).toBe('连接：drifting');
    expect(headline(row('room.socket.closed', { code: 1006 }))).toBe('连接异常断开 1006');
    expect(headline(row('room.command.decided', { outcome: 'success', isReplay: true }))).toBe(
      '服务端判定：成功（重放）',
    );
    expect(headline(row('room.audio.completed', { audioBatchId: 2, durationMs: 6110 }))).toBe(
      '播报 #2 播完 · 6.1 秒',
    );
    expect(headline(row('room.sync.completed', { durationMs: 380 }))).toBe('已同步 · 380 毫秒');
  });
});

describe('readSourcePages', () => {
  const page = (facts: Partial<RoomDiagnosticsPage>): RoomDiagnosticsPage => ({
    roomCode: '2705',
    roomId: ROOM_A,
    from: 0,
    to: 10_000,
    source: 'client',
    status: 'ok',
    events: [],
    oldest: null,
    next: null,
    ...facts,
  });

  it('joins the pages newest first and has more while the last page continues', () => {
    const first = page({ events: [row('room.action.ready', { time: 3 })], oldest: 3, next: 'c1' });
    const second = page({ events: [row('room.command.sent', { time: 2 })], oldest: 2, next: 'c2' });
    expect(readSourcePages([first, second])).toEqual({
      status: 'ok',
      events: [...first.events, ...second.events],
      hasMore: true,
      readFrom: 2,
    });
    expect(readSourcePages([first, page({})]).hasMore).toBe(false);
  });

  it('keeps paging past a page without rows, read from its oldest row before', () => {
    const first = page({ events: [row('room.action.ready', { time: 3 })], oldest: 3, next: 'c1' });
    expect(readSourcePages([first, page({ next: 'c2' })])).toMatchObject({
      hasMore: true,
      readFrom: 3,
    });
  });

  it('reads an empty first page as read back to the window end', () => {
    expect(readSourcePages([page({ next: 'c1' })])).toMatchObject({
      status: 'ok',
      events: [],
      hasMore: true,
      readFrom: 10_000,
    });
  });

  it("reports the first page's failure as the source's", () => {
    expect(readSourcePages([page({ status: 'timeout' })])).toMatchObject({
      status: 'timeout',
      hasMore: false,
    });
  });

  it('fails fast on a later page carrying a failure, or without a page', () => {
    const first = page({ events: [row('room.action.ready')], oldest: 1, next: 'c1' });
    expect(() => readSourcePages([first, page({ status: 'timeout' })])).toThrow('[FAIL-FAST]');
    expect(() => readSourcePages([])).toThrow('[FAIL-FAST]');
  });
});

describe('buildEntries', () => {
  it('orders both sources by time and joins one thing for several players (people)', () => {
    const entries = buildEntries({
      client: reading([
        row('room.action.ready', { time: 1_000, userId: 'u1' }),
        row('room.action.ready', { time: 1_500, userId: 'u2' }),
        row('room.action.ready', { time: 2_000, userId: 'u3' }),
      ]),
      server: reading([row('room.state.delivery', { time: 500, delivered: 3 })]),
    });
    expect(entries.map((entry) => [entry.kind, entry.rows.length])).toEqual([
      ['single', 1],
      ['people', 3],
    ]);
    expect(entries[0]?.rows[0]?.lane).toBe('server');
  });

  it("joins one player's burst (steps) and reads it by its first anomaly", () => {
    const [entry] = buildEntries({
      client: reading([
        row('room.link.changed', { time: 1_000, userId: 'u1', phase: 'waiting', cause: 'network' }),
        row('room.link.changed', { time: 1_400, userId: 'u1', phase: 'connecting' }),
        row('room.link.changed', { time: 1_800, userId: 'u1', phase: 'live' }),
      ]),
      server: EMPTY,
    });
    expect(entry?.kind).toBe('steps');
    expect(entry?.anomaly).toBe(true);
    expect(entry && headline(leadRow(entry))).toBe('连接：等待重连（网络断开）');
  });

  it('keeps rows apart across the window, the lanes and two room instances', () => {
    const entries = buildEntries({
      client: reading([
        row('room.action.ready', { time: 1_000, userId: 'u1' }),
        row('room.action.ready', { time: 3_500, userId: 'u2' }),
        row('room.action.ready', { time: 4_000, userId: 'u3', roomId: ROOM_B }),
      ]),
      server: reading([
        row('room.socket.closed', { time: 4_100, userId: 'u3', code: 1006, roomId: ROOM_B }),
      ]),
    });
    expect(entries.map((entry) => entry.rows.length)).toEqual([1, 1, 1, 1]);
    expect(entries.map((entry) => entry.anomaly)).toEqual([false, false, false, true]);
  });
});

describe('placeEntries', () => {
  it('marks a new day, another room instance and the quiet time since the entry above', () => {
    const entries = buildEntries({
      client: reading([
        row('room.action.ready', { time: 1_000, userId: 'u1' }),
        row('room.action.ready', { time: 61_000, userId: 'u2' }),
        row('room.action.ready', { time: 62_000, userId: 'u3', roomId: ROOM_B }),
        row('room.action.ready', { time: 90_000_000, userId: 'u3', roomId: ROOM_B }),
      ]),
      server: EMPTY,
    });
    const placed = placeEntries(entries, (time) => (time < 86_400_000 ? 'day 1' : 'day 2'));
    expect(
      placed.map(({ head, dayDivider, instanceChanged, gap }) => [
        head.time,
        dayDivider,
        instanceChanged,
        gap,
      ]),
    ).toEqual([
      [1_000, true, false, 0],
      [61_000, false, false, 60_000],
      [62_000, false, true, 1_000],
      [90_000_000, true, false, 0],
    ]);
  });
});
