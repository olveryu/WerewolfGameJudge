/** Strict response boundary for the two account usage views. */
import { z } from 'zod';

import { adminFetch } from './adminApi';

const count = z.int().nonnegative().nullable();
const common = { day: z.iso.date(), generatedAt: z.iso.datetime(), requests: count };
const schemas = {
  workers: z.strictObject({
    ...common,
    resource: z.literal('workers'),
    workerRequests: count,
    pageRequests: count,
    scriptRequests: count,
    overlap: z.boolean(),
  }),
  do: z.strictObject({
    ...common,
    resource: z.literal('do'),
    invocations: count,
    alarms: count,
    hibernation: count,
    inbound: count,
    unknownType: z.boolean(),
    rowsRead: count,
    rowsWritten: count,
  }),
};

export type AccountUsage = z.infer<(typeof schemas)[keyof typeof schemas]>;

/** Omit the day for today so that the Worker clock determines the current UTC day. */
export function fetchAccountUsage(
  resource: AccountUsage['resource'],
  day: string | null,
  signal: AbortSignal,
) {
  return adminFetch(
    '/admin/account-usage',
    (value) => {
      const data = schemas[resource].parse(value);
      if (day !== null && data.day !== day) throw new Error('后台用量日期与查询不符');
      return data;
    },
    day === null ? { resource } : { resource, day },
    signal,
  );
}
