import { z } from 'zod';

import { adminFetch } from './adminApi';

const count = z.int().nonnegative();
const counters = z.strictObject({
  a: count.nullable(),
  b: count.nullable(),
  excluded: count,
  unknown: count,
});
const report = z.strictObject({
  range: z.enum(['month', '24h', '7d']),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  retentionSeconds: count,
  covered: z.boolean(),
  totals: counters,
  buckets: z.array(counters.extend({ name: z.string() })),
  storage: z.array(
    z.strictObject({
      bucketName: z.string(),
      storageClass: z.string(),
      datetime: z.iso.datetime({ offset: true }),
      payloadSize: count,
      metadataSize: count,
      objectCount: count,
    }),
  ),
});

export type R2Usage = z.infer<typeof report>;

/** Reject mismatched windows rather than applying monthly allowances to rolling counts. */
export function fetchR2Usage(range: string, signal: AbortSignal) {
  return adminFetch(
    '/admin/r2-usage',
    (value) => {
      const data = report.parse(value);
      if (data.range !== range) throw new Error('R2 用量时间范围与查询不符');
      return data;
    },
    { range },
    signal,
  );
}
