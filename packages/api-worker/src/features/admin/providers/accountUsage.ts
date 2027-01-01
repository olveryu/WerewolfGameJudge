/** Account-wide daily usage. Never infer a zero from an absent analytics group. */
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

import type { Env } from '../../../env';
import { createLogger } from '../../../platform/observability/logger';
import { fetchAnalyticsGraphql } from './workerAnalytics';

const log = createLogger('admin-account-usage');
const failure = 'ACCOUNT_ANALYTICS_QUERY_FAILED';
const limit = 1000;
const count = z.int().nonnegative();
const requests = z.strictObject({ requests: count });
const scripts = z
  .array(
    z.strictObject({
      dimensions: z.strictObject({ scriptName: z.string().min(1) }),
      sum: requests,
    }),
  )
  .max(limit - 1);
const workers = z.strictObject({
  workersInvocationsAdaptive: scripts,
  pagesFunctionsInvocationsAdaptiveGroups: scripts,
});
const objects = z.strictObject({
  durableObjectsInvocationsAdaptiveGroups: z
    .array(
      z.strictObject({
        dimensions: z.strictObject({ type: z.string().min(1) }),
        sum: requests,
      }),
    )
    .max(limit - 1),
  durableObjectsPeriodicGroups: z
    .array(
      z.strictObject({
        sum: z.strictObject({
          rowsRead: count,
          rowsWritten: count,
          inboundWebsocketMsgCount: count,
        }),
      }),
    )
    .max(1),
});

const selections = {
  workers: `
    workersInvocationsAdaptive(limit: ${limit}, filter: { date: $day }) {
      dimensions { scriptName } sum { requests }
    }
    pagesFunctionsInvocationsAdaptiveGroups(limit: ${limit}, filter: { date: $day }) {
      dimensions { scriptName } sum { requests }
    }`,
  do: `
    durableObjectsInvocationsAdaptiveGroups(limit: ${limit}, filter: { date: $day }) {
      dimensions { type } sum { requests }
    }
    durableObjectsPeriodicGroups(limit: 2, filter: { date: $day }) {
      sum { rowsRead rowsWritten inboundWebsocketMsgCount }
    }`,
};

function total(rows: readonly { sum: { requests: number } }[]) {
  return rows.length ? count.parse(rows.reduce((sum, row) => sum + row.sum.requests, 0)) : null;
}

function workerUsage(data: z.infer<typeof workers>, script: string) {
  const rows = data.workersInvocationsAdaptive;
  const pages = data.pagesFunctionsInvocationsAdaptiveGroups;
  const names = new Set(rows.map((row) => row.dimensions.scriptName));
  const overlap = pages.some((row) => names.has(row.dimensions.scriptName));
  const workerRequests = total(rows);
  const pageRequests = total(pages);
  return {
    resource: 'workers' as const,
    workerRequests,
    pageRequests,
    overlap,
    scriptRequests: total(rows.filter((row) => row.dimensions.scriptName === script)),
    requests:
      overlap || workerRequests === null || pageRequests === null
        ? null
        : count.parse(workerRequests + pageRequests),
  };
}

function objectUsage(data: z.infer<typeof objects>) {
  const rows = data.durableObjectsInvocationsAdaptiveGroups;
  const periodic = data.durableObjectsPeriodicGroups[0]?.sum;
  const invocations = total(rows);
  const messages = rows.filter((row) => row.dimensions.type === 'hibernation');
  const hibernation = invocations === null ? null : (total(messages) ?? 0);
  const unknownType = rows.some(
    (row) => !['http', 'rpc', 'jsrpc', 'alarm', 'hibernation'].includes(row.dimensions.type),
  );
  // Hibernating messages already occur in invocations. Only ordinary sockets report periodic inbound messages.
  const estimate =
    invocations === null || hibernation === null || !periodic || unknownType
      ? null
      : invocations -
        hibernation +
        Math.ceil((hibernation + periodic.inboundWebsocketMsgCount) / 20);
  return {
    resource: 'do' as const,
    requests: estimate,
    invocations,
    hibernation,
    unknownType,
    alarms:
      invocations === null
        ? null
        : (total(rows.filter((row) => row.dimensions.type === 'alarm')) ?? 0),
    inbound: periodic?.inboundWebsocketMsgCount ?? null,
    rowsRead: periodic?.rowsRead ?? null,
    rowsWritten: periodic?.rowsWritten ?? null,
  };
}

/** Query a single UTC day within the last seven calendar days, including today. */
export async function queryAccountUsage(
  env: Env,
  resource: string | undefined,
  selectedDay?: string,
  now = new Date(),
  fetchImpl: typeof fetch = fetch,
) {
  const generatedAt = now.toISOString();
  const today = generatedAt.slice(0, 10);
  const day = selectedDay ?? today;
  if (
    (resource !== 'workers' && resource !== 'do') ||
    !z.iso.date().safeParse(day).success ||
    day > today ||
    Date.parse(today) - Date.parse(day) > 6 * 86400000
  ) {
    throw new HTTPException(400, { message: 'INVALID_USAGE_RANGE' });
  }
  const body = await fetchAnalyticsGraphql(
    env,
    `
    query AccountUsage($accountTag: string!, $day: Date!) {
      viewer { accounts(filter: { accountTag: $accountTag }) { ${selections[resource]} } }
    }`,
    { accountTag: env.CLOUDFLARE_ACCOUNT_ID, day },
    fetchImpl,
    failure,
  );
  const parsed = z
    .strictObject({
      errors: z.array(z.unknown()).max(0).nullish(),
      data: z.strictObject({
        viewer: z.strictObject({
          accounts: z.tuple([resource === 'workers' ? workers : objects]),
        }),
      }),
    })
    .safeParse(body);
  if (!parsed.success) {
    log.error('Invalid or truncated Cloudflare account analytics', {
      resource,
      day,
      issues: parsed.error.issues,
    });
    throw new HTTPException(502, { message: failure });
  }
  const [account] = parsed.data.data.viewer.accounts;
  const usage =
    'workersInvocationsAdaptive' in account
      ? workerUsage(account, env.CLOUDFLARE_WORKER_SCRIPT_NAME)
      : objectUsage(account);
  return { day, generatedAt, ...usage };
}
