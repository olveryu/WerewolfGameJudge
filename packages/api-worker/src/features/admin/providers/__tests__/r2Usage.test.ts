import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';

import { queryR2Usage } from '../r2Usage';

const now = new Date('2026-03-01T00:10:00Z');
function operation(
  actionType: string,
  requests: number,
  storageClass = 'Standard',
  actionStatus = 'success',
) {
  return {
    dimensions: { bucketName: 'media', actionType, storageClass, actionStatus },
    sum: { requests },
  };
}
const sample = {
  dimensions: { bucketName: 'media', storageClass: 'Standard', datetime: now.toISOString() },
  max: { payloadSize: 100, metadataSize: 4, objectCount: 1 },
};
function analytics(rows: ReturnType<typeof operation>[], maxPageSize = 10000) {
  const settings = { enabled: true, notOlderThan: 86400, maxPageSize };
  const account = {
    settings: { r2OperationsAdaptiveGroups: settings, r2StorageAdaptiveGroups: settings },
    r2OperationsAdaptiveGroups: rows,
    r2StorageAdaptiveGroups: [
      sample,
      {
        ...sample,
        dimensions: { ...sample.dimensions, datetime: '2026-02-28T23:50:00Z' },
        max: { ...sample.max, payloadSize: 200 },
      },
    ],
  };
  return vi.fn<typeof fetch>(async () =>
    Response.json({ data: { viewer: { accounts: [account] } } }),
  );
}

describe('R2 account analytics', () => {
  it('starts at UTC month boundary and keeps only the newest storage sample', async () => {
    const load = analytics([
      operation('UploadPartCopy', 1),
      operation('ListObjects', 2),
      operation('HeadObject', 4),
      operation('DeleteObject', 8),
      operation('PutObject', 16, 'Standard', 'userError'),
      operation('GetObject', 32, 'InfrequentAccess'),
      operation('NewOperation', 64),
    ]);
    const data = await queryR2Usage(env, 'month', now, load);
    expect(load.mock.calls[0]?.[1]?.body).toContain('2026-03-01T00:00:00.000Z');
    expect(data.totals).toEqual({ a: 3, b: 4, excluded: 24, unknown: 96 });
    expect(data.buckets).toEqual([{ name: 'media', ...data.totals }]);
    expect(data.storage).toEqual([{ ...sample.dimensions, ...sample.max }]);
    expect(data.covered).toBe(true);
  });
  it('distinguishes reported zero from absence and flags limited retention', async () => {
    const data = await queryR2Usage(env, '7d', now, analytics([operation('GetObject', 0)]));
    expect(data).toMatchObject({
      from: '2026-02-22T00:10:00.000Z',
      covered: false,
      totals: { a: null, b: 0 },
    });
  });
  it('rejects truncated or denied analytics instead of returning empty usage', async () => {
    await expect(queryR2Usage(env, '24h', now, analytics([], 2))).rejects.toThrow(
      'R2_ANALYTICS_QUERY_FAILED',
    );
    await expect(
      queryR2Usage(env, 'month', now, async () =>
        Response.json({ errors: [{ message: 'denied' }] }),
      ),
    ).rejects.toThrow('R2_ANALYTICS_QUERY_FAILED');
  });
});
