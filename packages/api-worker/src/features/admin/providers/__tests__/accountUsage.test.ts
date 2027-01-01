import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';

import { queryAccountUsage } from '../accountUsage';

const now = new Date('2026-01-01T00:00:00Z');
function analytics(account: unknown) {
  return vi.fn<typeof fetch>(async () =>
    Response.json({ data: { viewer: { accounts: [account] } }, errors: null }),
  );
}
function script(scriptName: string, requests: number) {
  return { dimensions: { scriptName }, sum: { requests } };
}
function invocation(type: string, requests: number) {
  return { dimensions: { type }, sum: { requests } };
}
const data = {
  workersInvocationsAdaptive: [script('werewolf-api', 10), script('other', 20)],
  pagesFunctionsInvocationsAdaptiveGroups: [script('page', 0)],
};
const objects = {
  durableObjectsInvocationsAdaptiveGroups: [
    invocation('http', 2),
    invocation('alarm', 1),
    invocation('hibernation', 21),
  ],
  durableObjectsPeriodicGroups: [
    { sum: { rowsRead: 0, rowsWritten: 15, inboundWebsocketMsgCount: 18 } },
  ],
};

describe('account usage', () => {
  it('uses UTC and adds Pages once without adding the configured script twice', async () => {
    const load = analytics({
      ...data,
      pagesFunctionsInvocationsAdaptiveGroups: [script('page', 5)],
    });
    await expect(queryAccountUsage(env, 'workers', undefined, now, load)).resolves.toMatchObject({
      day: '2026-01-01',
      workerRequests: 30,
      scriptRequests: 10,
      pageRequests: 5,
      requests: 35,
    });
    expect(load.mock.calls[0]?.[1]?.body).toContain('"day":"2026-01-01"');
    await expect(
      queryAccountUsage(env, 'workers', '2025-12-26', now, analytics(data)),
    ).resolves.toMatchObject({ requests: 30, pageRequests: 0 });
  });
  it.each(['2025-12-25', '2026-01-02', '2025-12-32', ''])(
    'rejects %s before fetching',
    async (day) => {
      const load = analytics(data);
      await expect(queryAccountUsage(env, 'workers', day, now, load)).rejects.toThrow(
        'INVALID_USAGE_RANGE',
      );
      expect(load).not.toHaveBeenCalled();
    },
  );
  it('withholds incomplete and potentially duplicated totals', async () => {
    for (const pages of [[], [script('other', 20)]]) {
      await expect(
        queryAccountUsage(
          env,
          'workers',
          undefined,
          now,
          analytics({ ...data, pagesFunctionsInvocationsAdaptiveGroups: pages }),
        ),
      ).resolves.toMatchObject({ requests: null, workerRequests: 30 });
    }
  });
  it('counts alarm once, discounts only incoming messages and separates SQLite rows', async () => {
    await expect(
      queryAccountUsage(env, 'do', undefined, now, analytics(objects)),
    ).resolves.toMatchObject({
      requests: 5,
      invocations: 24,
      alarms: 1,
      hibernation: 21,
      inbound: 18,
      rowsRead: 0,
      rowsWritten: 15,
    });
    await expect(
      queryAccountUsage(
        env,
        'do',
        undefined,
        now,
        analytics({
          ...objects,
          durableObjectsInvocationsAdaptiveGroups: [invocation('unknown', 1)],
        }),
      ),
    ).resolves.toMatchObject({ requests: null, unknownType: true, rowsWritten: 15 });
    await expect(
      queryAccountUsage(
        env,
        'do',
        undefined,
        now,
        analytics({ ...objects, durableObjectsPeriodicGroups: [] }),
      ),
    ).resolves.toMatchObject({ requests: null, rowsWritten: null, invocations: 24 });
  });
  it('rejects truncated, malformed, denied and partial results', async () => {
    for (const load of [
      analytics({
        ...data,
        workersInvocationsAdaptive: Array.from({ length: 1000 }, (_, i) => script(String(i), 1)),
      }),
      analytics({ ...data, workersInvocationsAdaptive: [script('bad', -1)] }),
      async () => new Response(null, { status: 403 }),
      async () =>
        Response.json({ data: { viewer: { accounts: [data] } }, errors: [{ message: 'denied' }] }),
      async () => Response.json({ data: { viewer: { accounts: [] } } }),
    ])
      await expect(queryAccountUsage(env, 'workers', undefined, now, load)).rejects.toThrow(
        'ACCOUNT_ANALYTICS_QUERY_FAILED',
      );
  });
});
