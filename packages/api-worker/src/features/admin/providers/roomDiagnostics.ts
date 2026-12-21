/** Read-only room history. Provider payloads and error bodies never cross the admin boundary. */
import { ROOM_CODE_PATTERN } from '@game-judge/game-engine/platform/protocol/roomCode';
import type { Handler } from 'hono';
import { z } from 'zod';

import type { AppEnv, Env } from '../../../env';
import { publicCommandId } from '../../../platform/commands/commandDiagnostics';
import { createLogger } from '../../../platform/observability/logger';

const log = createLogger('admin-room-diagnostics');
const LIMIT = 100;
const HOUR = 3600000;
const ranges = { '15m': HOUR / 4, '1h': HOUR, '24h': 24 * HOUR, '7d': 168 * HOUR };
const requestSchema = z.strictObject({
  roomCode: z.string().regex(ROOM_CODE_PATTERN),
  range: z.enum(['15m', '1h', '24h', '7d']),
  until: z.iso.datetime().optional(),
});
type Window = { roomCode: string; from: number; to: number };

const clientEvents = new Set([
  'room.link.changed',
  'room.visibility.changed',
  'room.sync.completed',
  'room.command.sent',
  'room.command.replayed',
  'room.command.settled',
  'room.action.ready',
  'room.action.blocked',
  'room.audio.started',
  'room.audio.completed',
  'room.audio.ackRequested',
  'room.audio.acknowledged',
]);
const legacyEvents = new Map([
  ['[WerewolfRuntime] Playing narration batch', 'room.audio.started'],
  ['[WerewolfRuntime] Narration batch completed', 'room.audio.completed'],
  ['[WerewolfRuntime] Acknowledging completed narration batch', 'room.audio.ackRequested'],
  ['[WerewolfRuntime] Room BGM lifecycle changed', 'room.bgm.changed'],
  ['[WerewolfRuntime] Room BGM released on host exit', 'room.bgm.released'],
]);
const serverEvents = new Map([
  ['websocket closed by peer', 'room.socket.closed'],
  ['room command decided', 'room.command.decided'],
  ['room command unavailable', 'room.command.unavailable'],
  ['room state delivery', 'room.state.delivery'],
  ['command throttled: too many pending commands', 'room.command.throttled'],
  ['websocket peer already left; delivery skipped', 'room.delivery.skipped'],
]);

const count = z.int().nonnegative();
const numericAttribute = z.union([count, z.string().regex(/^\d+$/).transform(Number).pipe(count)]);
const fields = z.object({
  roomId: z
    .string()
    .regex(/^[a-f0-9]{64}$/i)
    .nullish(),
  commandId: z.string().nullish(),
  revision: numericAttribute.nullish(),
  outcome: z
    .enum([
      'success',
      'domainRejected',
      'rejected',
      'unavailable',
      'undelivered',
      'cancelled',
      'protocolError',
      'conflict',
    ])
    .nullish(),
  phase: z.enum(['idle', 'connecting', 'syncing', 'live', 'waiting', 'closed']).nullish(),
  cause: z
    .enum(['offline', 'hidden', 'backoff', 'network', 'timeout', 'server', 'throttled'])
    .nullish(),
  reason: z.enum(['busy', 'disabled', 'narration', 'pending', 'offline']).nullish(),
  visible: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((value) => value === 'true')])
    .nullish(),
  audioBatchId: numericAttribute.nullish(),
  durationMs: numericAttribute.nullish(),
});
const workerFields = fields.omit({ reason: true }).extend({
  code: count.optional(),
  isReplay: z.boolean().optional(),
  phaseChanged: z.boolean().optional(),
  shouldBroadcast: z.boolean().optional(),
  delivered: count.optional(),
});
const sentryResponse = z.object({
  data: z.array(
    z
      .object({
        timestamp_precise: z.union([z.number(), z.string().regex(/^\d+$/)]),
        roomCode: z.string(),
        module: z.string().nullish(),
        event: z.string().nullish(),
        message: z.string(),
      })
      .passthrough(),
  ),
});
const cloudflareResponse = z.object({
  success: z.literal(true),
  result: z.object({
    run: z.object({ status: z.literal('COMPLETED') }),
    events: z.object({
      count,
      events: z.array(
        z.object({
          timestamp: count,
          source: z.object({ roomCode: z.string(), msg: z.string().optional() }).passthrough(),
        }),
      ),
    }),
  }),
});

function checkpoint(
  time: number,
  event: string,
  data: z.output<typeof workerFields> & { reason?: string | null },
) {
  return {
    ...data,
    time,
    event,
    commandId: data.commandId ? publicCommandId(data.commandId) : undefined,
  };
}

async function sentry(env: Env, window: Window, signal: AbortSignal) {
  const url = new URL(
    `https://sentry.io/api/0/organizations/${encodeURIComponent(env.SENTRY_LOGS_ORG)}/events/`,
  );
  url.search = new URLSearchParams({
    dataset: 'logs',
    query: `roomCode:${window.roomCode} project:${env.SENTRY_LOGS_PROJECT}`,
    start: new Date(window.from).toISOString(),
    end: new Date(window.to).toISOString(),
    sort: '-timestamp',
    per_page: String(LIMIT),
  }).toString();
  for (const key of [
    'timestamp',
    'timestamp_precise',
    'roomCode',
    'module',
    'event',
    'message',
    ...Object.keys(fields.shape),
  ])
    url.searchParams.append('field', key);
  const response = await fetch(url, {
    signal,
    redirect: 'manual',
    headers: { Authorization: `Bearer ${env.SENTRY_LOGS_READ_TOKEN}` },
  });
  if (!response.ok) return response.status;
  const { data } = sentryResponse.parse(await response.json());
  const events = data.flatMap((row) => {
    if (row.roomCode !== window.roomCode) throw new Error('Unexpected room');
    const event =
      row.module === 'RoomDiagnostics' && row.event && clientEvents.has(row.event)
        ? row.event
        : legacyEvents.get(row.message);
    if (!event) return [];
    const time = count.parse(Math.round(Number(row.timestamp_precise) / 1e6));
    return [checkpoint(time, event, row.module === 'RoomDiagnostics' ? fields.parse(row) : {})];
  });
  return {
    events,
    truncated:
      data.length >= LIMIT ||
      /rel="next";\s*results="true"/.test(response.headers.get('link') ?? ''),
  };
}

async function cloudflare(env: Env, window: Window, signal: AbortSignal) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/workers/observability/telemetry/query`;
  const response = await fetch(url, {
    method: 'POST',
    signal,
    redirect: 'manual',
    headers: {
      Authorization: `Bearer ${env.CF_OBSERVABILITY_READ_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      queryId: 'room-diagnostics',
      view: 'events',
      timeframe: { from: window.from, to: window.to },
      parameters: {
        datasets: ['cloudflare-workers'],
        limit: LIMIT,
        filterCombination: 'and',
        filters: [
          { key: 'roomCode', operation: 'eq', type: 'string', value: window.roomCode },
          {
            key: '$workers.scriptName',
            operation: 'eq',
            type: 'string',
            value: env.CLOUDFLARE_WORKER_SCRIPT_NAME,
          },
        ],
      },
    }),
  });
  if (!response.ok) return response.status;
  const { result } = cloudflareResponse.parse(await response.json());
  const rows = result.events.events;
  const events = rows.flatMap(({ source, timestamp }) => {
    if (source.roomCode !== window.roomCode) throw new Error('Unexpected room');
    const event = source.msg && serverEvents.get(source.msg);
    return event ? [checkpoint(timestamp, event, workerFields.parse(source))] : [];
  });
  return { events, truncated: rows.length >= LIMIT || result.events.count > rows.length };
}

async function readSource(provider: 'sentry' | 'cloudflare', env: Env, window: Window) {
  const signal = AbortSignal.timeout(8000);
  const failure = (
    status: 'unconfigured' | 'timeout' | 'invalid' | 'unavailable' | 'denied' | 'limited',
    httpStatus?: number,
  ) => {
    log.warn('room timeline source failed', {
      provider,
      status,
      httpStatus,
      roomCode: window.roomCode,
    });
    return { status, events: [], truncated: false };
  };
  if (
    provider === 'sentry'
      ? !env.SENTRY_LOGS_READ_TOKEN || !env.SENTRY_LOGS_ORG || !env.SENTRY_LOGS_PROJECT
      : !env.CF_OBSERVABILITY_READ_TOKEN ||
        !env.CLOUDFLARE_ACCOUNT_ID ||
        !env.CLOUDFLARE_WORKER_SCRIPT_NAME
  )
    return failure('unconfigured');
  try {
    const result = await (provider === 'sentry' ? sentry : cloudflare)(env, window, signal);
    if (typeof result === 'number')
      return failure(
        result === 429 ? 'limited' : result === 401 || result === 403 ? 'denied' : 'unavailable',
        result,
      );
    return { status: 'ok' as const, ...result };
  } catch (error) {
    if (signal.aborted) return failure('timeout');
    return failure(
      error instanceof z.ZodError || error instanceof SyntaxError ? 'invalid' : 'unavailable',
    );
  }
}

export const roomDiagnostics: Handler<AppEnv> = async (c) => {
  const parsed = requestSchema.safeParse({ ...c.req.query(), roomCode: c.req.param('roomCode') });
  const now = Date.now();
  const to = parsed.success && parsed.data.until ? Date.parse(parsed.data.until) : now;
  if (!parsed.success || to > now || to <= now - ranges['7d']) {
    return c.json(
      {
        success: false,
        reason: 'VALIDATION_ERROR',
        detail: '请输入有效的四位房间号和最近七天内的查询时间',
      },
      400,
    );
  }
  const { roomCode, range } = parsed.data;
  const window = { roomCode, from: Math.max(now - ranges['7d'], to - ranges[range]), to };
  const [client, server] = await Promise.all([
    readSource('sentry', c.env, window),
    readSource('cloudflare', c.env, window),
  ]);
  c.header('Cache-Control', 'no-store');
  return c.json({ ...window, client, server });
};
