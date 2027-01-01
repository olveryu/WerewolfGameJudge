import {
  buildEntries,
  headline,
  isAnomaly,
  leadRow,
  phaseName,
  placeEntries,
  readSourcePages,
  type RoomCheckpoint,
  type RoomDiagnosticsPage,
  roomDiagnosticsPageSchema,
  type RoomSourceReading,
} from '@/features/admin/model/roomDiagnostics';
import { inspectRoomTasks } from '@/features/admin/model/roomTaskHistory';
import {
  DELETED_ROOM_CODE,
  DIAGNOSED_CREATED_AT,
  DIAGNOSED_ROOM_CODE,
  DIAGNOSED_ROOM_ID,
  diagnosticsPage,
} from '@/mocks/adminMock/roomDiagnostics';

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
    ['a stale client', row('room.protocol.mismatch')],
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
  it('flags music failures and stalls, not normal pauses or recovery', () => {
    const music = row('room.bgm.playback', {
      bgmStage: 'stalled',
      audioContextState: 'running',
      volumePercent: 50,
    });
    expect(headline(music)).toBe('背景音乐 · 播放异常');
    expect(isAnomaly(music)).toBe(true);
    expect(isAnomaly({ ...music, bgmStage: 'failed' })).toBe(true);
    expect(isAnomaly({ ...music, bgmStage: 'paused' })).toBe(false);
    expect(isAnomaly({ ...music, bgmStage: 'recovered' })).toBe(false);
  });
  it('distinguishes a foreground stall from a visibility pause and a confirmed recovery', () => {
    const stalled = row('room.audio.stalled', { audioBatchId: 7, audioStage: 'starting' });
    expect(headline(stalled)).toBe('播报 #7 启动停滞');
    expect(isAnomaly(stalled)).toBe(true);
    expect(isAnomaly(row('room.audio.interrupted'))).toBe(false);
    expect(isAnomaly(row('room.audio.recovered'))).toBe(false);
  });
  it('names the fact that matters, in Chinese, and keeps an unknown code as recorded', () => {
    expect(headline(row('room.visibility.changed'))).toBe('页面可见性未知');
    expect(headline(row('room.visibility.changed', { visible: false }))).toBe('切到后台');
    expect(headline(row('room.protocol.mismatch'))).toContain('刷新页面');
    expect(headline(row('room.link.changed', { phase: 'waiting', cause: 'network' }))).toBe(
      '连接：等待重连（网络断开）',
    );
    expect(phaseName('drifting')).toBe('drifting');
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

  it('accepts only safe build and rejection metadata', () => {
    const decision = row('room.command.decided', {
      outcome: 'rejected',
      commandKind: 'roles.assign',
      rejectionCode: 'VALIDATION_ERROR',
    });
    expect(
      roomDiagnosticsPageSchema.safeParse(page({ source: 'server', events: [decision] })).success,
    ).toBe(true);
    for (const extra of [
      { commandKind: 'private' },
      { rejectionCode: 'private' },
      { clientBuild: 'private' },
    ]) {
      expect(
        roomDiagnosticsPageSchema.safeParse({
          ...page({ source: 'server' }),
          events: [{ ...decision, ...extra }],
        }).success,
      ).toBe(false);
    }
  });

  it('accepts connection reasons only from client action blocks and rejects unrecognised causes', () => {
    const block = row('room.action.blocked', { reason: 'syncing' });
    expect(roomDiagnosticsPageSchema.safeParse(page({ events: [block] })).success).toBe(true);
    expect(
      roomDiagnosticsPageSchema.safeParse(page({ source: 'server', events: [block] })).success,
    ).toBe(false);
    for (const invalid of [
      { ...block, reason: 'free text' },
      { ...block, event: 'room.action.ready' },
      { ...block, event: 'room.link.changed' },
    ])
      expect(roomDiagnosticsPageSchema.safeParse({ ...page({}), events: [invalid] }).success).toBe(
        false,
      );
  });

  it('accepts only the six stages, opaque task IDs and the original legacy row shape', () => {
    const taskId = crypto.randomUUID();
    const event = row('room.interaction.checkpoint', { taskId, stage: 'mounted' });
    for (const stage of ['mounted', 'confirm', 'guarded', 'armed', 'reading', 'resume'] as const) {
      expect(
        roomDiagnosticsPageSchema.safeParse(page({ events: [{ ...event, stage }] })).success,
      ).toBe(true);
    }
    expect(
      roomDiagnosticsPageSchema.safeParse(page({ events: [row('room.action.ready')] })).success,
    ).toBe(true);
    for (const invalid of [
      { ...event, stage: undefined },
      { ...event, stage: 'playing' },
      { ...event, taskId: 'secret' },
      { ...event, target: 9 },
      { ...event, audioStage: 'starting' },
      { ...event, event: 'room.audio.failed' },
      { ...event, roomId: ROOM_B },
    ]) {
      expect(roomDiagnosticsPageSchema.safeParse({ ...page({}), events: [invalid] }).success).toBe(
        false,
      );
    }
    expect(
      roomDiagnosticsPageSchema.safeParse(page({ events: [event], source: 'server' })).success,
    ).toBe(false);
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

  describe('player task evidence', () => {
    const taskId = crypto.randomUUID();
    const commandId = crypto.randomUUID();
    const player = { taskId, userId: 'u1', revision: 7 };
    const ready = row('room.action.ready', player);
    const sent = row('room.command.sent', { ...player, commandId });
    const decision = row('room.command.decided', {
      userId: 'u1',
      commandId,
      outcome: 'success',
      isReplay: true,
    });
    it.each([
      ['reading', 'disabled', '阅读资料'],
      ['resume', 'narration', '恢复播报'],
    ] as const)(
      'keeps %s over its paired generic block, then shows recovery across pages',
      (stage, reason, text) => {
        const specific = row('room.interaction.checkpoint', { ...player, stage });
        const block = row('room.action.blocked', { ...player, reason });
        const client = reading([block, specific]);
        const [waiting] = inspectRoomTasks({ client, server: EMPTY });
        expect(waiting?.gate).toContain(text);
        expect(waiting?.suspect).toBe(false);
        const [recovered] = inspectRoomTasks({
          client: reading([ready, block, specific]),
          server: EMPTY,
        });
        expect(recovered?.gate).toContain('随后恢复可操作');
        expect(recovered?.client.map(headline)).toEqual([
          headline(specific),
          headline(block),
          '可以操作',
        ]);
      },
    );

    it('never clears an offline block by proximity, another task, reused room, another player or missing identity', () => {
      const offline = row('room.action.blocked', { ...player, reason: 'offline' });
      const client = reading([
        offline,
        ...[
          { taskId: crypto.randomUUID() },
          { roomId: ROOM_B },
          { userId: 'u2' },
          { roomId: null },
          { userId: undefined },
          { taskId: undefined },
        ].map((extra) => ({ ...ready, ...extra, time: 1001 })),
      ]);
      const tasks = inspectRoomTasks({ client, server: EMPTY });
      expect(tasks).toHaveLength(4);
      expect(tasks.filter((task) => task.suspect).map((task) => task.gate)).toEqual([
        '疑似卡在操作入口：离线受阻',
      ]);
      expect(inspectRoomTasks({ client, server: EMPTY }, 'u2')).toHaveLength(1);
      expect(
        buildEntries({ client, server: EMPTY }, 'u2').flatMap((entry) => entry.rows),
      ).toHaveLength(1);
    });

    it('keeps the last timestamp and offline gate through a mount, then resolves only that gate on ready', () => {
      const offline = row('room.action.blocked', { ...player, reason: 'offline' });
      const mounted = row('room.interaction.checkpoint', {
        ...player,
        stage: 'mounted',
        time: 1100,
      });
      const [waiting] = inspectRoomTasks({ client: reading([offline, mounted]), server: EMPTY });
      expect(waiting?.last.time).toBe(1100);
      expect(waiting?.suspect).toBe(true);
      const [recovered] = inspectRoomTasks({
        client: reading([offline, mounted, { ...ready, time: 1200 }]),
        server: EMPTY,
      });
      expect(recovered?.gate).toContain('恢复可操作');
      expect(recovered?.anomaly).toBe(true);
      expect(recovered?.suspect).toBe(false);
    });

    it('keeps separate command outcomes when another attempt on the same task succeeds', () => {
      const failure = row('room.command.settled', {
        ...player,
        commandId,
        outcome: 'undelivered',
        cause: 'network',
      });
      const success = row('room.command.settled', {
        ...player,
        commandId: crypto.randomUUID(),
        time: 2000,
        outcome: 'success',
      });
      const [task] = inspectRoomTasks({ client: reading([failure, success]), server: EMPTY });
      expect(task?.results.map((result) => [result.commandId, result.suspect])).toEqual([
        [commandId, true],
        [success.commandId, false],
      ]);
    });

    it('matches a replay only by scoped command, and keeps an explicit client failure despite server success', () => {
      const failure = row('room.command.settled', {
        ...player,
        commandId,
        outcome: 'undelivered',
        cause: 'timeout',
        time: 9000,
      });
      const client = reading([
        sent,
        { ...sent, event: 'room.command.replayed', time: 5000 },
        failure,
      ]);
      const server = reading([
        { ...decision, time: 1 },
        { ...decision, userId: 'u2' },
        { ...decision, roomId: ROOM_B },
        { ...decision, userId: undefined },
        { ...decision, commandId: crypto.randomUUID() },
      ]);
      const [task] = inspectRoomTasks({ client, server });
      expect(task?.server).toHaveLength(1);
      expect(task?.results[0]?.text).toMatch(/疑似卡在回执确认.*连接超时.*成功（重放）/);
      const [recovered] = inspectRoomTasks({
        client: reading([
          ...client.events,
          { ...failure, time: 10000, outcome: 'success', cause: undefined },
        ]),
        server,
      });
      expect(recovered?.suspect).toBe(false);
      expect(recovered?.results[0]?.text).toContain('重试后已成功');
    });

    it('does not join a disputed command or infer a stall from a guard, silence or a rule refusal', () => {
      const client = reading([
        sent,
        { ...sent, taskId: crypto.randomUUID() },
        row('room.command.settled', {
          ...player,
          commandId,
          outcome: 'domainRejected',
          time: 90000,
        }),
        row('room.interaction.checkpoint', { ...player, stage: 'guarded' }),
        row('room.interaction.checkpoint', {
          ...player,
          taskId: crypto.randomUUID(),
          stage: 'mounted',
        }),
      ]);
      const tasks = inspectRoomTasks({ client, server: reading([decision]) });
      expect(tasks.filter((task) => task.ambiguous)).toHaveLength(2);
      expect(tasks.flatMap((task) => task.server)).toEqual([]);
      expect(tasks.some((task) => task.suspect || task.anomaly)).toBe(false);
    });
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

it('decodes mock pages with all six stages and isolates reused identities when one source fails', () => {
  const read = (source: 'client' | 'server', listed: boolean) => {
    const target = {
      source,
      roomId: listed ? DIAGNOSED_ROOM_ID : null,
      roomCode: listed ? DIAGNOSED_ROOM_CODE : DELETED_ROOM_CODE,
      from: 0,
      to: DIAGNOSED_CREATED_AT + 86400000,
    };
    const first = roomDiagnosticsPageSchema.parse(diagnosticsPage({ ...target, cursor: null }));
    const pages = [first];
    if (first.next)
      pages.push(
        roomDiagnosticsPageSchema.parse(diagnosticsPage({ ...target, cursor: first.next })),
      );
    return readSourcePages(pages);
  };
  const timeline = { client: read('client', true), server: read('server', true) };
  const tasks = inspectRoomTasks(timeline);
  expect(
    new Set(tasks.flatMap((task) => task.client.flatMap((row) => (row.stage ? [row.stage] : [])))),
  ).toEqual(new Set(['reading', 'mounted', 'guarded', 'confirm', 'armed', 'resume']));
  expect(tasks.find((task) => task.suspect)?.results[0]?.text).toMatch(/回执确认.*超时.*重放/);
  const deleted = { client: read('client', false), server: read('server', false) };
  expect(deleted.server.status).toBe('timeout');
  const history = inspectRoomTasks(deleted);
  expect(new Set(history.map((task) => task.roomId)).size).toBe(2);
  expect(
    history.every(
      (task) => task.client.every((row) => row.roomId === task.roomId) && task.server.length === 0,
    ),
  ).toBe(true);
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
