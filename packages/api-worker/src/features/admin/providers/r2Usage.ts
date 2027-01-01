/** Read-only account analytics, not a billing export. */
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

import type { Env } from '../../../env';
import { createLogger } from '../../../platform/observability/logger';
import { fetchAnalyticsGraphql } from './workerAnalytics';

const log = createLogger('admin-r2-usage');
const failure = 'R2_ANALYTICS_QUERY_FAILED';
const limit = 10000;
const count = z.int().nonnegative();
const settings = z.strictObject({ enabled: z.boolean(), notOlderThan: count, maxPageSize: count });
const dimensions = { bucketName: z.string(), storageClass: z.string() };
const accountSchema = z.strictObject({
  settings: z.strictObject({
    r2OperationsAdaptiveGroups: settings,
    r2StorageAdaptiveGroups: settings,
  }),
  r2OperationsAdaptiveGroups: z.array(
    z.strictObject({
      dimensions: z.strictObject({
        ...dimensions,
        actionType: z.string(),
        actionStatus: z.string(),
      }),
      sum: z.strictObject({ requests: count }),
    }),
  ),
  r2StorageAdaptiveGroups: z.array(
    z.strictObject({
      dimensions: z.strictObject({ ...dimensions, datetime: z.iso.datetime({ offset: true }) }),
      max: z.strictObject({ payloadSize: count, metadataSize: count, objectCount: count }),
    }),
  ),
});
const envelope = z.strictObject({
  errors: z.array(z.unknown()).max(0).nullish(),
  data: z.strictObject({ viewer: z.strictObject({ accounts: z.tuple([accountSchema]) }) }),
});

const query = `query R2Usage($accountTag: string!, $from: Time!, $to: Time!, $recent: Time!) {
  viewer { accounts(filter: {accountTag: $accountTag}) {
    settings {
      r2OperationsAdaptiveGroups { enabled notOlderThan maxPageSize }
      r2StorageAdaptiveGroups { enabled notOlderThan maxPageSize }
    }
    r2OperationsAdaptiveGroups(limit: ${limit}, filter: {datetime_geq: $from, datetime_leq: $to}) {
      dimensions { bucketName actionType actionStatus storageClass }
      sum { requests }
    }
    r2StorageAdaptiveGroups(limit: ${limit}, filter: {datetime_geq: $recent, datetime_leq: $to}, orderBy: [datetime_DESC]) {
      dimensions { bucketName storageClass datetime }
      max { payloadSize metadataSize objectCount }
    }
  } }
}`;

// https://developers.cloudflare.com/r2/pricing/ — never classify by verb prefix.
const classA = new Set([
  'ListBuckets',
  'PutBucket',
  'ListObjects',
  'PutObject',
  'CopyObject',
  'CompleteMultipartUpload',
  'CreateMultipartUpload',
  'LifecycleStorageTierTransition',
  'ListMultipartUploads',
  'UploadPart',
  'UploadPartCopy',
  'ListParts',
  'PutBucketEncryption',
  'PutBucketCors',
  'PutBucketLifecycleConfiguration',
]);
const classB = new Set([
  'HeadBucket',
  'HeadObject',
  'GetObject',
  'UsageSummary',
  'GetBucketEncryption',
  'GetBucketLocation',
  'GetBucketCors',
  'GetBucketLifecycleConfiguration',
]);
const free = new Set(['DeleteObject', 'DeleteBucket', 'AbortMultipartUpload']);

function counters(): { a: number | null; b: number | null; excluded: number; unknown: number } {
  return { a: null, b: null, excluded: 0, unknown: 0 };
}

type Account = z.infer<typeof accountSchema>;

function summarize(account: Account) {
  const totals = counters();
  const buckets = new Map<string, ReturnType<typeof counters>>();
  for (const {
    dimensions: { bucketName, actionType, actionStatus, storageClass },
    sum,
  } of account.r2OperationsAdaptiveGroups) {
    const bucket = buckets.get(bucketName) ?? counters();
    buckets.set(bucketName, bucket);
    let key: keyof typeof totals;
    if (free.has(actionType) || ['internalError', 'userError'].includes(actionStatus))
      key = 'excluded';
    else if (actionStatus !== 'success' || storageClass.toLowerCase() !== 'standard')
      key = 'unknown';
    else if (classA.has(actionType)) key = 'a';
    else if (classB.has(actionType)) key = 'b';
    else key = 'unknown';
    for (const target of [bucket, totals]) {
      target[key] = count.parse((target[key] ?? 0) + sum.requests);
    }
  }
  // Latest sample per bucket and tier. Maxima across a whole month are not a snapshot.
  const latest = new Map<string, Account['r2StorageAdaptiveGroups'][number]>();
  for (const row of account.r2StorageAdaptiveGroups) {
    const { bucketName, storageClass } = row.dimensions;
    const key = JSON.stringify([bucketName, storageClass]);
    if (!latest.has(key)) latest.set(key, row);
  }
  return {
    totals,
    buckets: Array.from(buckets, ([name, values]) => ({ name, ...values })),
    storage: Array.from(latest.values(), ({ dimensions, max }) => ({ ...dimensions, ...max })),
  };
}

/** UTC month to date or a rolling window; storage is always a recent snapshot. */
export async function queryR2Usage(
  env: Env,
  range = 'month',
  now = new Date(),
  fetchImpl: typeof fetch = fetch,
) {
  if (range !== 'month' && range !== '24h' && range !== '7d') {
    throw new HTTPException(400, { message: 'INVALID_USAGE_RANGE' });
  }
  const to = now.toISOString();
  const from =
    range === 'month'
      ? `${to.slice(0, 7)}-01T00:00:00.000Z`
      : new Date(now.getTime() - (range === '24h' ? 1 : 7) * 86400000).toISOString();
  const recent = new Date(now.getTime() - 3600000).toISOString();
  const body = await fetchAnalyticsGraphql(
    env,
    query,
    { accountTag: env.CLOUDFLARE_ACCOUNT_ID, from, to, recent },
    fetchImpl,
    failure,
  );
  const parsed = envelope.safeParse(body);
  if (!parsed.success) {
    log.error('Invalid R2 analytics response', { range, issues: parsed.error.issues });
    throw new HTTPException(502, { message: failure });
  }
  const [account] = parsed.data.data.viewer.accounts;
  const operations = account.settings.r2OperationsAdaptiveGroups;
  const storage = account.settings.r2StorageAdaptiveGroups;
  if (
    !operations.enabled ||
    !storage.enabled ||
    account.r2OperationsAdaptiveGroups.length >= Math.min(limit, operations.maxPageSize) ||
    account.r2StorageAdaptiveGroups.length >= Math.min(limit, storage.maxPageSize)
  ) {
    log.error('Unavailable or truncated R2 analytics', { range, operations, storage });
    throw new HTTPException(502, { message: failure });
  }
  return {
    range,
    from,
    to,
    retentionSeconds: operations.notOlderThan,
    covered: now.getTime() - Date.parse(from) <= operations.notOlderThan * 1000,
    ...summarize(account),
  };
}
