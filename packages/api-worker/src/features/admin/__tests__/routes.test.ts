/**
 * Admin room list — integration tests
 *
 * Verifies GET /admin/rooms derives gamesStarted / lastStartedAt from the room_game_starts
 * ledger and participantCount from room_participants, so the admin portal can tell played vs
 * never-played rooms without opening each room. Runs in the Workers runtime via
 * @cloudflare/vitest-plugin with D1.
 */

import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { adminRoutes } from '../routes';

const ADMIN_TOKEN = 'test-admin-token-do-not-use-in-production';
const HOST_USER_ID = 'admin-rooms-host-user';
const PARTICIPANT_USER_ID = 'admin-rooms-participant-user';
const PAGE_ROOMS = 50;
const STARTS_PER_ROOM = 2;
/**
 * Rows read per listed room, measured on local D1 for rooms × starts = 25×0, 25×2, 50×0, 50×2 and
 * 50×4: 100, 248, 200, 498 and 698 rows. A room with no starts costs 4 rows (the total count, the
 * ordered page, the host lookup and the participant probe); a room with starts costs 2 more plus
 * 2 per start, because COUNT and MAX each walk that room's own ledger range. 50 × (4 + 2 + 2 × 2)
 * = 500 against the measured 498; a scan of the whole ledger per room would grow with every room.
 */
const ROOM_PAGE_READ_BUDGET = PAGE_ROOMS * (4 + 2 + 2 * STARTS_PER_ROOM);

interface AdminRoom {
  id: string;
  code: string;
  hostUserId: string;
  hostName: string | null;
  hostCountry: string | null;
  gamesStarted: number;
  lastStartedAt: string | null;
  participantCount: number;
  createdAt: string;
}

interface AdminRoomsResponse {
  rooms: AdminRoom[];
  total: number;
}

async function getRooms(token: string): Promise<Response> {
  return SELF.fetch('https://test.local/admin/rooms', {
    headers: { 'X-Admin-Token': token },
  });
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM rooms').run();
  await env.DB.prepare(
    `INSERT OR REPLACE INTO users (id, display_name, last_country, is_anonymous, created_at, updated_at)
     VALUES (?, 'AdminHost', 'JP', 0, datetime('now'), datetime('now'))`,
  )
    .bind(HOST_USER_ID)
    .run();
  await env.DB.prepare(
    `INSERT OR REPLACE INTO users (id, display_name, is_anonymous, created_at, updated_at)
     VALUES (?, 'AdminParticipant', 0, datetime('now'), datetime('now'))`,
  )
    .bind(PARTICIPANT_USER_ID)
    .run();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The statements that write one room with its start ledger and participants. */
function roomStatements(
  id: string,
  code: string,
  startedAts: readonly string[],
  participantUserIds: readonly string[] = [],
): D1PreparedStatement[] {
  return [
    env.DB.prepare(
      `INSERT INTO rooms (
        id, code, game_type, host_user_id, creation_id, config_json, status,
        created_at, updated_at
      ) VALUES (?, ?, 'werewolf', ?, ?, '{}', 'active', datetime('now'), datetime('now'))`,
    ).bind(id, code, HOST_USER_ID, `creation-${id}`),
    ...startedAts.map((startedAt, index) =>
      env.DB.prepare(
        'INSERT INTO room_game_starts (room_id, started_revision, started_at) VALUES (?, ?, ?)',
      ).bind(id, index + 1, startedAt),
    ),
    ...participantUserIds.map((userId) =>
      env.DB.prepare(
        "INSERT INTO room_participants (room_id, user_id, joined_at) VALUES (?, ?, '2026-06-30')",
      ).bind(id, userId),
    ),
  ];
}

/** Insert a room row with one ledger row per start time and the given participant users. */
async function insertRoom(
  id: string,
  code: string,
  startedAts: readonly string[],
  participantUserIds: readonly string[] = [],
): Promise<void> {
  await env.DB.batch(roomStatements(id, code, startedAts, participantUserIds));
}

describe('room diagnostics', () => {
  const until = () => new Date().toISOString();
  const pathFor = (source: 'client' | 'server', extra = '') =>
    `/rooms/4722/diagnostics?source=${source}&until=${encodeURIComponent(until())}${extra}`;
  const headers = { 'X-Admin-Token': ADMIN_TOKEN };
  const roomId = 'a'.repeat(64);
  const bindings = () => ({
    ...env,
    SENTRY_LOGS_ORG: 'test',
    SENTRY_LOGS_PROJECT: 'web',
    SENTRY_LOGS_READ_TOKEN: 'sentry-read-only',
    CF_OBSERVABILITY_READ_TOKEN: 'cf-read-only',
  });
  const cloudflareRow = (timestamp: number, id: string, source: Record<string, unknown>) => ({
    timestamp,
    $metadata: { id },
    source: { roomCode: '4722', ...source },
  });
  const cloudflarePage = (events: readonly unknown[]) =>
    Response.json({
      success: true,
      result: { run: { status: 'COMPLETED' }, events: { count: events.length, events } },
    });

  it('requires admin access and a bounded room query before contacting providers', async () => {
    const external = vi.fn();
    vi.stubGlobal('fetch', external);
    expect((await adminRoutes.request(pathFor('client'), {}, bindings())).status).toBe(401);
    for (const invalid of [
      pathFor('client').replace('4722', 'abc'),
      pathFor('client').replace('source=client', 'source=both'),
      '/rooms/4722/diagnostics?source=client',
      `/rooms/4722/diagnostics?source=client&until=2020-01-01T00:00:00Z`,
      pathFor('client', '&roomId=not-a-room'),
      pathFor('client', `&cursor=${encodeURIComponent('has space')}`),
      pathFor('client', `&since=${encodeURIComponent(new Date(Date.now() + 60000).toISOString())}`),
    ]) {
      expect((await adminRoutes.request(invalid, { headers }, bindings())).status).toBe(400);
    }
    expect(external).not.toHaveBeenCalled();
  });

  it('reads one Sentry page of a room instance with its player and next cursor', async () => {
    const commandId = crypto.randomUUID();
    const time = Date.now() - 10000;
    const since = new Date(Date.now() - 3600000).toISOString();
    const external = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const target = new URL(request.url);
      expect(target.hostname).toBe('sentry.io');
      const query = target.searchParams.get('query');
      expect(
        query?.startsWith(
          `roomCode:4722 roomId:${roomId} project:web ((module:RoomDiagnostics AND event:[`,
        ),
      ).toBe(true);
      // The provider filters to checkpoints: the diagnostics events, then the legacy lines.
      expect(query).toContain('room.command.sent, ');
      expect(query).toContain('room.interaction.checkpoint');
      expect(query).toContain(') OR message:"[WerewolfRuntime] Playing narration batch" OR ');
      expect(query?.endsWith('message:"[WerewolfRuntime] Room BGM released on host exit")')).toBe(
        true,
      );
      expect(target.searchParams.get('sort')).toBe('-timestamp');
      expect(target.searchParams.get('start')).toBe(since);
      expect(target.searchParams.get('per_page')).toBe('100');
      expect(target.searchParams.get('cursor')).toBe('0:100:0');
      expect(target.searchParams.getAll('field')).toEqual(
        expect.arrayContaining([
          'timestamp',
          'user.id',
          'roomId',
          'taskId',
          'stage',
          'audioStage',
          'clientBuild',
          'tags[revision,number]',
          'tags[audioBatchId,number]',
          'tags[durationMs,number]',
          'tags[retryCount,number]',
          'tags[positionMs,number]',
          'tags[mediaReadyState,number]',
          'tags[visible,boolean]',
          'tags[mediaPaused,boolean]',
        ]),
      );
      expect(request.headers.get('Authorization')).toBe('Bearer sentry-read-only');
      return Response.json(
        {
          data: [
            {
              roomCode: '4722',
              timestamp_precise: String(time) + '000000',
              module: 'RoomDiagnostics',
              event: 'room.command.sent',
              clientBuild: '123456abcdef',
              message: 'private',
              roomId,
              commandId,
              'user.id': 'user-1',
              extra: 'private',
            },
          ],
        },
        {
          headers: {
            Link:
              '<https://sentry.io/x?cursor=0:0:1>; rel="previous"; results="true"; cursor="0:0:1", ' +
              '<https://sentry.io/x?cursor=0:200:0>; rel="next"; results="true"; cursor="0:200:0"',
          },
        },
      );
    });
    vi.stubGlobal('fetch', external);
    const response = await adminRoutes.request(
      pathFor(
        'client',
        `&roomId=${roomId}&since=${encodeURIComponent(since)}&cursor=${encodeURIComponent('0:100:0')}`,
      ),
      { headers },
      bindings(),
    );
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      roomCode: '4722',
      roomId,
      from: Date.parse(since),
      source: 'client',
      status: 'ok',
      next: '0:200:0',
      oldest: time,
      events: [
        {
          time,
          roomId,
          commandId,
          event: 'room.command.sent',
          userId: 'user-1',
          clientBuild: '123456abcdef',
        },
      ],
    });
    expect(JSON.stringify(body)).not.toContain('private');
  });

  it('returns only safe interaction facts and opaque task links, including sparse Sentry columns', async () => {
    const taskId = crypto.randomUUID();
    const commandId = crypto.randomUUID();
    const stages = ['mounted', 'confirm', 'guarded', 'armed', 'reading', 'resume'];
    const time = Date.now() - 1000;
    const base = {
      roomCode: '4722',
      roomId,
      timestamp_precise: `${time}000000`,
      module: 'RoomDiagnostics',
      message: 'private',
      target: 'private',
      actionKey: 'private',
      command: 'private',
      role: 'private',
      'user.id': 'u1',
      taskId,
      'tags[revision,number]': '4',
      stage: '',
      audioStage: null,
      reason: '',
      cause: null,
      'tags[visible,boolean]': '',
      'tags[durationMs,number]': '',
      commandId: '',
    };
    const data = [
      ...stages.map((stage) => ({
        ...base,
        event: 'room.interaction.checkpoint',
        stage,
        audioStage: 'loading',
        commandId,
      })),
      { ...base, event: 'room.action.blocked', reason: 'disabled' },
      { ...base, event: 'room.command.sent', commandId },
      { ...base, event: 'room.command.replayed', commandId },
      { ...base, event: 'room.command.settled', commandId, outcome: 'success' },
      { ...base, event: 'room.action.ready', taskId: 'private', 'user.id': '' },
      { ...base, event: 'room.audio.failed', stage: 'private', audioStage: 'playing' },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ data })),
    );
    const response = await adminRoutes.request(pathFor('client'), { headers }, bindings());
    const body: unknown = await response.json();
    const common = { time, roomId, userId: 'u1', revision: 4, taskId };
    expect(body).toMatchObject({
      status: 'ok',
      events: [
        ...stages.map((stage) => ({ ...common, event: 'room.interaction.checkpoint', stage })),
        { ...common, event: 'room.action.blocked', reason: 'disabled' },
        { ...common, event: 'room.command.sent', commandId },
        { ...common, event: 'room.command.replayed', commandId },
        { ...common, event: 'room.command.settled', commandId, outcome: 'success' },
        { event: 'room.action.ready', revision: 4 },
        { event: 'room.audio.failed', audioStage: 'playing' },
      ],
    });
    const encoded = JSON.stringify(body);
    expect(encoded).not.toContain('private');
    expect(encoded.match(/"taskId"/g)).toHaveLength(10);
    expect(encoded.match(/"audioStage"/g)).toHaveLength(1);
    expect(encoded.match(/"commandId"/g)).toHaveLength(3);
  });

  it('preserves the actual connection hold only on client block rows and rejects unknown reasons', async () => {
    const reasons = ['syncing', 'connecting', 'backoff', 'hidden', 'idle', 'closed', 'offline'];
    const base = {
      roomCode: '4722',
      roomId,
      timestamp_precise: `${Date.now() - 1000}000000`,
      module: 'RoomDiagnostics',
      message: 'private',
      event: 'room.action.blocked',
      taskId: crypto.randomUUID(),
      'user.id': 'u1',
    };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ data: reasons.map((reason) => ({ ...base, reason })) }),
        )
        .mockResolvedValueOnce(Response.json({ data: [{ ...base, reason: 'private' }] }))
        .mockResolvedValueOnce(
          cloudflarePage([
            cloudflareRow(Date.now() - 1000, 'e1', {
              roomId,
              msg: 'websocket closed by peer',
              code: 1000,
              reason: 'offline',
              taskId: base.taskId,
            }),
          ]),
        ),
    );
    const read = async (source: 'client' | 'server') =>
      (await adminRoutes.request(pathFor(source), { headers }, bindings())).json();
    expect(await read('client')).toMatchObject({
      status: 'ok',
      events: reasons.map((reason) => ({ reason, taskId: base.taskId })),
    });
    expect(await read('client')).toMatchObject({ status: 'invalid', events: [] });
    const server = await read('server');
    expect(server).toMatchObject({
      status: 'ok',
      events: [{ event: 'room.socket.closed', code: 1000 }],
    });
    expect(JSON.stringify(server)).not.toMatch(/offline|taskId/);
  });

  it('reports an invalid interaction stage as an invalid source, not as playback or free text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: [
            {
              roomCode: '4722',
              roomId,
              timestamp_precise: `${Date.now() - 1000}000000`,
              module: 'RoomDiagnostics',
              message: 'private',
              event: 'room.interaction.checkpoint',
              stage: 'playing',
              audioStage: 'playing',
            },
          ],
        }),
      ),
    );
    const response = await adminRoutes.request(pathFor('client'), { headers }, bindings());
    expect(await response.json()).toMatchObject({ status: 'invalid', events: [], next: null });
  });

  it('keeps zero playback progress and a false pause flag without exposing the cue', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        expect(new URL(new Request(input).url).searchParams.get('query')).toContain(
          'room.audio.stalled',
        );
        return Response.json({
          data: [
            {
              roomCode: '4722',
              roomId,
              timestamp_precise: String(Date.now() - 1000) + '000000',
              module: 'RoomDiagnostics',
              message: 'private',
              audioKey: 'private',
              event: 'room.audio.stalled',
              audioStage: 'starting',
              'tags[durationMs,number]': 10000,
              'tags[positionMs,number]': 0,
              'tags[mediaPaused,boolean]': false,
              'tags[mediaReadyState,number]': 4,
              'tags[retryCount,number]': 0,
              'tags[audioBatchId,number]': 1,
            },
            {
              roomCode: '4722',
              roomId,
              timestamp_precise: String(Date.now() - 2000) + '000000',
              module: 'RoomDiagnostics',
              message: 'private',
              event: 'room.bgm.playback',
              bgmStage: 'stalled',
              bgmTrack: 'gustave',
              audioContextState: 'interrupted',
              track: 'private',
              'tags[positionMs,number]': 0,
              'tags[volumePercent,number]': '35',
              'tags[trackDurationMs,number]': 92000,
              'tags[mediaPaused,boolean]': false,
            },
          ],
        });
      }),
    );
    const response = await adminRoutes.request(pathFor('client'), { headers }, bindings());
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      status: 'ok',
      events: [
        {
          event: 'room.audio.stalled',
          audioStage: 'starting',
          durationMs: 10000,
          audioBatchId: 1,
          positionMs: 0,
          mediaPaused: false,
          mediaReadyState: 4,
          retryCount: 0,
        },
        {
          event: 'room.bgm.playback',
          roomId,
          bgmStage: 'stalled',
          bgmTrack: 'gustave',
          audioContextState: 'interrupted',
          positionMs: 0,
          volumePercent: 35,
          trackDurationMs: 92000,
          mediaPaused: false,
        },
      ],
    });
    expect(JSON.stringify(body)).not.toContain('private');
  });

  it('ends the Sentry reading when the next link has no results', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { data: [] },
          {
            headers: {
              Link: '<https://sentry.io/x>; rel="next"; results="false"; cursor="0:100:0"',
            },
          },
        ),
      ),
    );
    const response = await adminRoutes.request(pathFor('client'), { headers }, bindings());
    expect(await response.json()).toMatchObject({
      status: 'ok',
      events: [],
      oldest: null,
      next: null,
    });
  });

  it('fails a Sentry page whose row is not a checkpoint the query asked for', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: [
            {
              roomCode: '4722',
              timestamp_precise: String(Date.now() - 1000) + '000000',
              module: 'Other',
              message: 'private',
            },
          ],
        }),
      ),
    );
    const response = await adminRoutes.request(pathFor('client'), { headers }, bindings());
    expect(await response.json()).toMatchObject({ status: 'invalid', events: [], next: null });
  });

  it('distinguishes foreground, background and missing visibility and rejects invalid revisions', async () => {
    const base = {
      roomCode: '4722',
      roomId,
      timestamp_precise: `${Date.now() - 1000}000000`,
      module: 'RoomDiagnostics',
      message: 'private',
    };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            data: [true, false, null].map((visible) => ({
              ...base,
              event: 'room.visibility.changed',
              'tags[visible,boolean]': visible,
            })),
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            data: [{ ...base, event: 'room.sync.completed', 'tags[revision,number]': -1 }],
          }),
        ),
    );
    const read = async () =>
      (await adminRoutes.request(pathFor('client'), { headers }, bindings())).json();
    const result = await read();
    expect(result).toMatchObject({
      status: 'ok',
      events: [{ visible: true }, { visible: false }, { event: 'room.visibility.changed' }],
    });
    expect(result).not.toHaveProperty('events.2.visible');
    expect(await read()).toMatchObject({ status: 'invalid', events: [] });
  });

  it('pages Cloudflare events by the last event id and keeps only safe fields', async () => {
    const commandId = crypto.randomUUID();
    const time = Date.now() - 10000;
    const rows = Array.from({ length: 100 }, (_, index) =>
      cloudflareRow(time - index, `event-${index}`, {
        roomId,
        msg: index === 0 ? 'room command decided' : 'room state delivery',
        commandId,
        outcome: index === 0 ? 'rejected' : 'success',
        commandKind: index === 0 ? 'roles.assign' : undefined,
        rejectionCode: index === 0 ? 'VALIDATION_ERROR' : undefined,
        revision: 4,
        userId: index === 0 ? 'user-1' : undefined,
        payload: 'private',
      }),
    );
    const external = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      expect(request.headers.get('Authorization')).toBe('Bearer cf-read-only');
      const body: unknown = await request.json();
      expect(body).toMatchObject({
        view: 'events',
        limit: 100,
        offset: 'event-99-previous',
        offsetDirection: 'next',
        parameters: {
          filters: [
            { key: 'roomCode', value: '4722' },
            { key: 'roomId', value: roomId },
            { key: '$workers.scriptName', value: env.CLOUDFLARE_WORKER_SCRIPT_NAME },
            {
              key: 'msg',
              operation: 'in',
              type: 'string',
              value:
                'websocket closed by peer,room command decided,room command unavailable,' +
                'room state delivery,command throttled: too many pending commands,' +
                'websocket peer already left; delivery skipped,room protocol mismatch',
            },
          ],
        },
      });
      expect(body).not.toHaveProperty('parameters.limit');
      // The events view takes no order; the newest-first order is checked per page instead.
      expect(body).not.toHaveProperty('parameters.orderBy');
      return cloudflarePage(rows);
    });
    vi.stubGlobal('fetch', external);
    const response = await adminRoutes.request(
      pathFor('server', `&roomId=${roomId}&cursor=event-99-previous`),
      { headers },
      bindings(),
    );
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      source: 'server',
      status: 'ok',
      next: 'event-99',
      oldest: time - 99,
    });
    expect(body).toHaveProperty(
      'events',
      expect.arrayContaining([
        {
          time,
          event: 'room.command.decided',
          roomId,
          commandId,
          outcome: 'rejected',
          commandKind: 'roles.assign',
          rejectionCode: 'VALIDATION_ERROR',
          revision: 4,
          userId: 'user-1',
        },
      ]),
    );
    expect(JSON.stringify(body)).not.toContain('private');
  });

  it('ends the Cloudflare reading on a short page, including old closes without an instance', async () => {
    const time = Date.now() - 10000;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        cloudflarePage([
          cloudflareRow(time, 'event-0', {
            msg: 'websocket closed by peer',
            code: 1006,
            reason: 'private',
            userId: 'user-2',
          }),
        ]),
      ),
    );
    const response = await adminRoutes.request(pathFor('server'), { headers }, bindings());
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      roomId: null,
      next: null,
      events: [{ event: 'room.socket.closed', code: 1006, userId: 'user-2' }],
    });
    expect(JSON.stringify(body)).not.toContain('private');
  });

  it('rejects a provider row from another room instance as an invalid source', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        cloudflarePage([
          cloudflareRow(Date.now() - 1000, 'event-0', {
            roomId: 'b'.repeat(64),
            msg: 'room command decided',
          }),
        ]),
      ),
    );
    const response = await adminRoutes.request(
      pathFor('server', `&roomId=${roomId}`),
      { headers },
      bindings(),
    );
    expect(await response.json()).toMatchObject({ status: 'invalid', events: [], next: null });
  });

  it('fails a Cloudflare page that is not newest first', async () => {
    const time = Date.now() - 10000;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        cloudflarePage([
          cloudflareRow(time, 'event-0', { msg: 'room state delivery' }),
          cloudflareRow(time + 1, 'event-1', { msg: 'room state delivery' }),
        ]),
      ),
    );
    const response = await adminRoutes.request(pathFor('server'), { headers }, bindings());
    expect(await response.json()).toMatchObject({ status: 'invalid', events: [], next: null });
  });

  it('fails a Cloudflare page whose row is not a checkpoint the query asked for', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        cloudflarePage([cloudflareRow(Date.now() - 1000, 'event-0', { msg: 'private line' })]),
      ),
    );
    const response = await adminRoutes.request(pathFor('server'), { headers }, bindings());
    expect(await response.json()).toMatchObject({ status: 'invalid', events: [], next: null });
  });

  it('reports provider failures separately from a successful empty result', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        new URL(new Request(input).url).hostname === 'sentry.io'
          ? new Response('private', { status: 403 })
          : cloudflarePage([]),
      ),
    );
    const client = await adminRoutes.request(pathFor('client'), { headers }, bindings());
    expect(await client.json()).toMatchObject({ status: 'denied', events: [], next: null });
    const server = await adminRoutes.request(pathFor('server'), { headers }, bindings());
    expect(await server.json()).toMatchObject({ status: 'ok', events: [], next: null });
  });
});

describe('GET /admin/rooms game-start visibility', () => {
  it('counts the start ledger and participants of a played room independently', async () => {
    const lastStartedAt = '2026-06-30T08:15:00.000Z';
    await insertRoom(
      'room-played',
      '1111',
      ['2026-06-30T07:00:00.000Z', lastStartedAt, '2026-06-30T07:30:00.000Z'],
      [HOST_USER_ID, PARTICIPANT_USER_ID],
    );

    const res = await getRooms(ADMIN_TOKEN);
    expect(res.status).toBe(200);

    const body = await res.json<AdminRoomsResponse>();
    const room = body.rooms.find((r) => r.code === '1111');
    if (!room) throw new Error('room 1111 missing from /admin/rooms response');
    expect(room.gamesStarted).toBe(3);
    expect(room.lastStartedAt).toBe(lastStartedAt);
    expect(room.participantCount).toBe(2);
    expect(room.hostName).toBe('AdminHost');
    expect(room.hostCountry).toBe('JP');
  });

  it('returns zero / null for a never-started room', async () => {
    await insertRoom('room-fresh', '2222', []);

    const res = await getRooms(ADMIN_TOKEN);
    expect(res.status).toBe(200);

    const body = await res.json<AdminRoomsResponse>();
    const room = body.rooms.find((r) => r.code === '2222');
    if (!room) throw new Error('room 2222 missing from /admin/rooms response');
    expect(room.gamesStarted).toBe(0);
    expect(room.lastStartedAt).toBeNull();
    expect(room.participantCount).toBe(0);
  });

  it('reads each listed room through its own ledger rows', async () => {
    await env.DB.batch(
      Array.from({ length: PAGE_ROOMS }, (_, index) =>
        roomStatements(
          `room-page-${index}`,
          String(5000 + index),
          Array.from({ length: STARTS_PER_ROOM }, (_, start) => `2026-06-30T0${start}:00:00.000Z`),
        ),
      ).flat(),
    );
    const measured = createRowCountingDb(env.DB);

    const res = await adminRoutes.request(
      `/rooms?limit=${PAGE_ROOMS}`,
      { headers: { 'X-Admin-Token': ADMIN_TOKEN } },
      { ...env, DB: measured.db },
    );

    expect(res.status).toBe(200);
    expect((await res.json<AdminRoomsResponse>()).rooms).toHaveLength(PAGE_ROOMS);
    expect(measured.counts.rowsRead).toBeLessThanOrEqual(ROOM_PAGE_READ_BUDGET);
  });

  it('rejects requests without the admin token', async () => {
    await insertRoom('room-auth', '3333', ['2026-06-30T07:00:00.000Z']);

    const res = await SELF.fetch('https://test.local/admin/rooms');
    expect(res.status).toBe(401);
  });
});

it('protects R2 analytics before validating the requested window', async () => {
  const url = 'https://test.local/admin/r2-usage?range=90d';
  expect((await SELF.fetch(url)).status).toBe(401);
  expect((await SELF.fetch(url, { headers: { 'X-Admin-Token': 'invalid' } })).status).toBe(403);
  expect((await SELF.fetch(url, { headers: { 'X-Admin-Token': ADMIN_TOKEN } })).status).toBe(400);
});

describe('GET /admin/account-usage', () => {
  it.each(['workers', 'do'])('protects %s usage before contacting Analytics', async (resource) => {
    const url = `https://test.local/admin/account-usage?resource=${resource}`;
    expect((await SELF.fetch(url)).status).toBe(401);
    expect((await SELF.fetch(url, { headers: { 'X-Admin-Token': 'invalid' } })).status).toBe(403);
    expect(
      (await SELF.fetch(`${url}&day=2026-02-31`, { headers: { 'X-Admin-Token': ADMIN_TOKEN } }))
        .status,
    ).toBe(400);
  });
});

describe('GET /admin/request-traffic', () => {
  it('combines platform, HTTP, and WebSocket analytics behind admin authentication', async () => {
    const externalFetch = vi.fn<typeof fetch>(async (input, init) => {
      const request = new Request(input, init);
      if (request.url === 'https://api.cloudflare.com/client/v4/graphql') {
        return Response.json({
          data: {
            viewer: {
              accounts: [
                {
                  workersInvocationsAdaptive: [{ sum: { requests: 9, errors: 1, subrequests: 3 } }],
                },
              ],
            },
          },
          errors: null,
        });
      }

      const sqlQuery = await request.text();
      if (sqlQuery.includes("blob1 = 'HTTP_REQUEST'")) {
        return Response.json({
          data: [
            {
              bucket: 1788134400,
              method: 'POST',
              route: '/room/command',
              status: 200,
              requestCount: 7,
              durationTotalMs: 70,
            },
          ],
        });
      }
      if (sqlQuery.includes("blob1 = 'WEBSOCKET_MESSAGE'")) {
        return Response.json({
          data: [
            {
              messageType: 'SYNC',
              messageCount: 2,
              deliveryCount: 2,
              transferredBytes: 160,
            },
          ],
        });
      }
      throw new Error(`Unexpected external analytics request: ${request.url}`);
    });
    vi.stubGlobal('fetch', externalFetch);

    const response = await SELF.fetch(
      'https://test.local/admin/request-traffic?from=2026-08-31T00%3A00%3A00Z&to=2026-08-31T01%3A00%3A00Z',
      { headers: { 'X-Admin-Token': ADMIN_TOKEN } },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      platform: { requests: 9, errors: 1, subrequests: 3 },
      requestCountDelta: 2,
      http: { totalRequests: 7 },
      realtime: { stateSyncRequests: 2 },
    });
    expect(externalFetch).toHaveBeenCalledTimes(3);
  });

  it('rejects ranges over 30 days before querying analytics providers', async () => {
    const externalFetch = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', externalFetch);

    const response = await SELF.fetch(
      'https://test.local/admin/request-traffic?from=2026-07-01T00%3A00%3A00Z&to=2026-08-31T00%3A00%3A00Z',
      { headers: { 'X-Admin-Token': ADMIN_TOKEN } },
    );

    expect(response.status).toBe(400);
    expect(externalFetch).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated request-traffic queries', async () => {
    const response = await SELF.fetch(
      'https://test.local/admin/request-traffic?from=2026-08-31T00%3A00%3A00Z&to=2026-08-31T01%3A00%3A00Z',
    );

    expect(response.status).toBe(401);
  });
});
