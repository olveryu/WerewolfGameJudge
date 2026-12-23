import {
  fetchLibraryItems,
  fetchRequestTraffic,
  fetchRoomDiagnosticsPage,
  fetchUserCountries,
  fetchUserRewards,
  fetchUsers,
  getTimeRange,
  grantUserReward,
} from '@/features/admin/services/adminApi';
import { verifyAdminPassword } from '@/features/admin/services/adminAuth';
import { expireAdminSession } from '@/features/admin/services/adminCredentialStore';
import { wordSubmissionsApi } from '@/features/admin/services/wordSubmissionsApi';

vi.mock('@/features/admin/services/adminCredentialStore', () => ({
  readAdminCredential: vi.fn(() => 'credential'),
  expireAdminSession: vi.fn(),
}));

const mockFetch = vi.fn<(...args: [RequestInfo | URL, RequestInit?]) => Promise<Response>>();

function lastRequestUrl(): URL {
  const input = mockFetch.mock.lastCall?.[0];
  if (input === undefined) throw new Error('no request was made');
  return new URL(input instanceof Request ? input.url : input);
}

describe('adminApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = mockFetch;
  });

  it('sends authorization edits as PATCH and deletion as DELETE through the shared admin transport', async () => {
    const id = '20000000-0000-4000-8000-000000000001';
    const input = {
      name: 'Muse',
      description: '',
      games: ['drawguess'] as const,
      dailyQuota: 10,
      pendingQuota: 20,
    };
    const body = {
      ...input,
      games: [...input.games],
      id,
      status: 'active',
      pending: 0,
      submittedToday: 0,
      createdAt: '2026-11-13T00:00:00.000Z',
      credential: null,
    };
    mockFetch.mockResolvedValueOnce(Response.json(body));
    await expect(
      wordSubmissionsApi.updateAgent(id, { ...input, games: [...input.games] }),
    ).resolves.toEqual(body);
    expect(mockFetch).toHaveBeenLastCalledWith(
      expect.stringMatching(new RegExp(`/agents/${id}$`)),
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ ...input, games: [...input.games] }),
        headers: { 'X-Admin-Token': 'credential', 'Content-Type': 'application/json' },
      }),
    );
    mockFetch.mockResolvedValueOnce(Response.json({ success: true }));
    await expect(wordSubmissionsApi.deleteAgent(id)).resolves.toEqual({ success: true });
    expect(mockFetch).toHaveBeenLastCalledWith(
      expect.stringMatching(new RegExp(`/agents/${id}$`)),
      expect.objectContaining({ method: 'DELETE', headers: { 'X-Admin-Token': 'credential' } }),
    );
    expect(mockFetch.mock.calls.at(-1)?.[1]?.body).toBeUndefined();
    mockFetch.mockResolvedValueOnce(Response.json({ success: 'true' }));
    await expect(wordSubmissionsApi.deleteAgent(id)).rejects.toThrow();
  });

  it('reads one room instance from its creation, a page at a time, and rejects a mismatched answer', async () => {
    const roomId = 'a'.repeat(64);
    const target = { roomCode: '2705', roomId, since: '2026-12-21T04:31:00.000Z' };
    const until = '2026-12-21T06:00:00.000Z';
    const page = {
      roomCode: '2705',
      roomId,
      from: Date.parse(target.since),
      to: Date.parse(until),
      source: 'server',
      status: 'ok',
      events: [
        {
          time: Date.parse(until) - 1,
          event: 'room.socket.closed',
          roomId,
          code: 1006,
          userId: 'u1',
        },
      ],
      oldest: Date.parse(until) - 1,
      next: 'older',
    };
    mockFetch.mockResolvedValueOnce(Response.json(page));
    await expect(
      fetchRoomDiagnosticsPage(target, 'server', until, 'newer', new AbortController().signal),
    ).resolves.toEqual(page);
    const url = lastRequestUrl();
    expect(url.pathname).toMatch(/\/admin\/rooms\/2705\/diagnostics$/);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      source: 'server',
      until,
      roomId,
      since: target.since,
      cursor: 'newer',
    });

    mockFetch.mockResolvedValueOnce(Response.json({ ...page, source: 'client' }));
    await expect(
      fetchRoomDiagnosticsPage(target, 'server', until, null, new AbortController().signal),
    ).rejects.toThrow('不一致');
  });

  it('reads a code over the look-back without an instance', async () => {
    mockFetch.mockResolvedValueOnce(
      Response.json({
        roomCode: '9579',
        roomId: null,
        from: 0,
        to: 1,
        source: 'client',
        status: 'timeout',
        events: [],
        oldest: null,
        next: null,
      }),
    );
    await fetchRoomDiagnosticsPage(
      { roomCode: '9579', roomId: null },
      'client',
      '2026-12-21T06:00:00.000Z',
      null,
      new AbortController().signal,
    );
    const url = lastRequestUrl();
    expect(Object.fromEntries(url.searchParams)).toEqual({
      source: 'client',
      until: '2026-12-21T06:00:00.000Z',
    });
  });

  it.each([401, 403])('treats status %s as an invalid credential', async (status) => {
    mockFetch.mockResolvedValue(new Response(null, { status }));
    await expect(verifyAdminPassword('credential')).resolves.toBe(false);
  });

  it('checks credentials with the no-content session endpoint, without a stats query', async () => {
    mockFetch.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(verifyAdminPassword('credential')).resolves.toBe(true);
    expect(mockFetch).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/admin\/session$/),
      expect.any(Object),
    );
  });

  it('sends cursor/search filters without offset pagination and decodes the next cursor', async () => {
    mockFetch.mockResolvedValue(Response.json({ users: [], nextCursor: 'next-page' }));
    await expect(fetchUsers({ q: 'player@example.com', cursor: 'current-page' })).resolves.toEqual({
      users: [],
      nextCursor: 'next-page',
    });
    const input = mockFetch.mock.calls[0]?.[0];
    if (typeof input !== 'string') throw new Error('Expected URL string');
    const url = new URL(input);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: 'player@example.com',
      cursor: 'current-page',
      sort: 'created_at',
      order: 'desc',
    });
  });

  it('loads all country options and rejects malformed country responses', async () => {
    mockFetch.mockResolvedValueOnce(Response.json({ countries: ['AU', 'CN', 'JP', 'US'] }));
    await expect(fetchUserCountries()).resolves.toEqual({ countries: ['AU', 'CN', 'JP', 'US'] });
    expect(mockFetch).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/admin\/users\/countries$/),
      expect.any(Object),
    );
    mockFetch.mockResolvedValueOnce(Response.json({ countries: ['invalid'] }));
    await expect(fetchUserCountries()).rejects.toThrow('must be a country code');
    mockFetch.mockResolvedValueOnce(Response.json({ countries: ['CN'], total: 1 }));
    await expect(fetchUserCountries()).rejects.toThrow('unsupported fields');
  });

  it('fetches library items with status/search/cursor filters', async () => {
    const body = {
      game: 'drawguess',
      items: [
        {
          id: 'item-1',
          identity: 'word-item-1',
          batchId: 'batch-1',
          agentName: 'Muse',
          game: 'drawguess',
          title: '大熊猫',
          category: '动物',
          definition: '大熊猫的释义。',
          createdAt: '2026-11-14T00:00:00.000Z',
          status: 'pending',
          duplicateOf: null,
          contentHash: 'abc',
          revision: 0,
        },
      ],
      totals: { submissions: {} },
      nextCursor: 'next-page',
    };
    mockFetch.mockResolvedValueOnce(Response.json(body));
    await expect(
      fetchLibraryItems('drawguess', {
        status: 'approved',
        category: '动物',
        search: '玫瑰花',
        cursor: 'current-page',
      }),
    ).resolves.toEqual(body);
    const input = mockFetch.mock.calls[0]?.[0];
    if (typeof input !== 'string') throw new Error('Expected URL string');
    const url = new URL(input);
    expect(url.pathname).toMatch(/\/admin\/words\/drawguess\/library-items$/);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      status: 'approved',
      category: '动物',
      search: '玫瑰花',
      cursor: 'current-page',
    });
    mockFetch.mockResolvedValueOnce(
      Response.json({ ...body, items: [{ ...body.items[0], status: 'nope' }] }),
    );
    await expect(fetchLibraryItems('drawguess')).rejects.toThrow('unsupported status');
    mockFetch.mockResolvedValueOnce(Response.json({ ...body, extra: true }));
    await expect(fetchLibraryItems('drawguess')).rejects.toThrow('unsupported fields');
  });

  it('revokes an expired session before surfacing a failed API request', async () => {
    mockFetch.mockResolvedValue(
      Response.json({ success: false, reason: 'INVALID_ADMIN_TOKEN' }, { status: 403 }),
    );
    await expect(fetchUsers()).rejects.toThrow('INVALID_ADMIN_TOKEN');
    expect(expireAdminSession).toHaveBeenCalledOnce();
  });

  it('surfaces non-authentication failures instead of reporting a bad password', async () => {
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ success: false, reason: 'INTERNAL_ERROR' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(verifyAdminPassword('credential')).rejects.toThrow(
      'Admin API 500: INTERNAL_ERROR',
    );
  });

  it('rejects non-canonical credential input before making a request', async () => {
    await expect(verifyAdminPassword(' credential ')).rejects.toThrow('trimmed non-empty string');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('fetches request traffic for the exact selected time range', async () => {
    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          generatedAt: '2026-08-31T00:02:00.000Z',
          platform: { requests: 0, errors: 0, subrequests: 0 },
          requestCountDelta: 0,
          http: {
            totalRequests: 0,
            clientErrorRequests: 0,
            serverErrorRequests: 0,
            successfulWebSocketConnections: 0,
            failedWebSocketConnections: 0,
            routes: [],
            series: [],
          },
          realtime: {
            stateSyncRequests: 0,
            commandRequests: 0,
            stateUpdateBroadcasts: 0,
            stateUpdateDeliveries: 0,
            stateUpdateBytes: 0,
            downlinkDeliveries: 0,
            downlinkBytes: 0,
            invalidClientMessages: 0,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      fetchRequestTraffic('2026-08-31T00:00:00Z', '2026-08-31T00:02:00Z'),
    ).resolves.toMatchObject({
      platform: { requests: 0 },
    });
    const requestInput = mockFetch.mock.calls[0]?.[0];
    if (requestInput === undefined) throw new Error('Expected one Admin API request');
    const requestUrl =
      typeof requestInput === 'string'
        ? new URL(requestInput)
        : requestInput instanceof URL
          ? requestInput
          : new URL(requestInput.url);
    expect(requestUrl.pathname).toBe('/admin/request-traffic');
    expect(requestUrl.searchParams.get('from')).toBe('2026-08-31T00:00:00Z');
    expect(requestUrl.searchParams.get('to')).toBe('2026-08-31T00:02:00Z');
  });

  it.each([
    ['1h', 60 * 60 * 1_000],
    ['24h', 24 * 60 * 60 * 1_000],
  ] as const)('creates an exact trailing %s range', (preset, expectedDurationMs) => {
    const range = getTimeRange(preset);

    expect(new Date(range.to).getTime() - new Date(range.from).getTime()).toBe(expectedDurationMs);
  });

  it('posts an exact reward identity and decodes balances and history', async () => {
    const input = {
      id: '99b71298-c798-49ad-bb47-dc54d21d2384',
      packType: 'golden' as const,
      count: 100,
      reason: '活动奖励',
    };
    const grant = {
      ...input,
      unit: 'pack' as const,
      userId: 'recipient',
      balanceBefore: 5,
      balanceAfter: 105,
      createdAt: '2026-09-18T00:00:00Z',
    };
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify(grant)));
    await expect(grantUserReward('recipient', input)).resolves.toEqual(grant);
    expect(mockFetch).toHaveBeenLastCalledWith(
      expect.stringContaining('/admin/users/recipient/rewards'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(input),
        headers: { 'X-Admin-Token': 'credential', 'Content-Type': 'application/json' },
      }),
    );
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ normalPacks: 0, goldenPacks: 105, grants: [grant] })),
    );
    await expect(fetchUserRewards('recipient')).resolves.toMatchObject({
      goldenPacks: 105,
      grants: [grant],
    });
  });
});
