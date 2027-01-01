/**
 * Read-only room history, one source and one page per request. Provider payloads and error bodies
 * never cross the admin boundary; each source pages with its own cursor (Sentry's `Link` cursor,
 * the Workers Observability `offset` event id), returned as an opaque `next`.
 *
 * Each query asks the provider for exactly the checkpoint rows the panel reads (the event filter
 * runs at the provider, not after it), so a page's rows are a page of checkpoints and its `next`
 * continues them. A row the query should not have returned fails the page as `invalid`.
 */
import { ROOM_COMMAND_KINDS } from '@game-judge/game-engine/platform/protocol/commands';
import { ROOM_REJECTION_CODES } from '@game-judge/game-engine/platform/protocol/reasons';
import { ROOM_CODE_PATTERN } from '@game-judge/game-engine/platform/protocol/roomCode';
import type { Handler } from 'hono';
import { z } from 'zod';

import type { AppEnv, Env } from '../../../env';
import { publicCommandId } from '../../../platform/commands/commandDiagnostics';
import { createLogger } from '../../../platform/observability/logger';

const log = createLogger('admin-room-diagnostics');
/** Rows per page and source (Sentry's events endpoint serves at most 100 per page). */
const PAGE_SIZE = 100;
/** How far back both log stores are read. */
const LOOKBACK_MS = 7 * 24 * 3600000;
const ROOM_ID_PATTERN = /^[a-f0-9]{64}$/i;
const requestSchema = z.strictObject({
  roomCode: z.string().regex(ROOM_CODE_PATTERN),
  source: z.enum(['client', 'server']),
  /** The fixed end of every page of one reading. */
  until: z.iso.datetime(),
  /** A room instance's creation: the reading starts there instead of seven days back. */
  since: z.iso.datetime().optional(),
  /** Only this room instance's rows; without it every room that used the code is read. */
  roomId: z.string().regex(ROOM_ID_PATTERN).optional(),
  /** The `next` of the previous page, passed back unchanged. */
  cursor: z
    .string()
    .regex(/^[\x21-\x7e]{1,256}$/)
    .optional(),
});
type Window = { roomCode: string; roomId: string | null; from: number; to: number };

/** A provider row that contradicts the query that read it: the page is `invalid`. */
class UnexpectedProviderRow extends Error {
  override readonly name = 'UnexpectedProviderRow';
}

const clientEvents = new Set([
  'room.link.changed',
  'room.visibility.changed',
  'room.sync.completed',
  'room.command.sent',
  'room.command.replayed',
  'room.command.settled',
  'room.action.ready',
  'room.action.blocked',
  'room.interaction.checkpoint',
  'room.audio.started',
  'room.audio.playbackStarted',
  'room.audio.interrupted',
  'room.audio.stalled',
  'room.audio.failed',
  'room.audio.retryRequested',
  'room.audio.recovered',
  'room.audio.completed',
  'room.audio.ackRequested',
  'room.audio.acknowledged',
  'room.bgm.playback',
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
  ['room protocol mismatch', 'room.protocol.mismatch'],
]);

const count = z.int().nonnegative();
const numericAttribute = z.union([count, z.string().regex(/^\d+$/).transform(Number).pipe(count)]);
const booleanAttribute = z.union([
  z.boolean(),
  z.enum(['true', 'false']).transform((value) => value === 'true'),
]);
const fields = z.object({
  roomId: z.string().regex(ROOM_ID_PATTERN).nullish(),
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
  reason: z
    .enum([
      'busy',
      'disabled',
      'narration',
      'pending',
      'offline',
      'syncing',
      'connecting',
      'backoff',
      'hidden',
      'idle',
      'closed',
    ])
    .nullish(),
  visible: booleanAttribute.nullish(),
  audioStage: z.enum(['loading', 'starting', 'playing']).nullish(),
  retryCount: numericAttribute.nullish(),
  positionMs: numericAttribute.nullish(),
  mediaReadyState: numericAttribute.pipe(count.max(4)).nullish(),
  mediaPaused: booleanAttribute.nullish(),
  audioBatchId: numericAttribute.nullish(),
  durationMs: numericAttribute.nullish(),
});
const bgmFields = fields
  .pick({ roomId: true, positionMs: true, mediaReadyState: true, mediaPaused: true, visible: true })
  .extend({
    bgmStage: z.enum([
      'requested',
      'started',
      'progress',
      'stalled',
      'recovered',
      'failed',
      'paused',
      'stopped',
      'context',
    ]),
    bgmTrack: z
      .string()
      .regex(/^[a-zA-Z0-9]{1,40}$/)
      .optional(),
    audioContextState: z.enum(['running', 'suspended', 'interrupted', 'closed', 'unavailable']),
    volumePercent: numericAttribute.pipe(count.max(100)),
    trackDurationMs: numericAttribute.optional(),
  });
const clientKeys = new Set([...Object.keys(fields.shape), ...Object.keys(bgmFields.shape)]);
const workerFields = fields.omit({ reason: true }).extend({
  commandKind: z.enum(ROOM_COMMAND_KINDS).optional(),
  rejectionCode: z.enum(ROOM_REJECTION_CODES).optional(),
  userId: z.string().min(1).nullish(),
  code: count.optional(),
  isReplay: z.boolean().optional(),
  phaseChanged: z.boolean().optional(),
  shouldBroadcast: z.boolean().optional(),
  delivered: count.optional(),
});
const interactionStage = z.enum(['mounted', 'confirm', 'guarded', 'armed', 'reading', 'resume']);
const interactionFields = fields.pick({ roomId: true, revision: true });
const taskIdSchema = z.uuidv4();
const clientBuildSchema = z.string().regex(/^[a-f0-9]{12}$/);

// Bare Sentry columns select strings, even when a numeric or boolean tag has the same name.
const sentryColumns = new Map([
  ['volumePercent', 'tags[volumePercent,number]'],
  ['trackDurationMs', 'tags[trackDurationMs,number]'],
  ...['revision', 'audioBatchId', 'durationMs', 'retryCount', 'positionMs', 'mediaReadyState'].map(
    (key) => [key, `tags[${key},number]`] as const,
  ),
  ...['visible', 'mediaPaused'].map((key) => [key, `tags[${key},boolean]`] as const),
]);

function sentryColumn(key: string): string {
  return sentryColumns.get(key) ?? key;
}

/** Sentry returns empty columns for attributes absent on this particular log line. */
function clientFacts(event: string, row: Record<string, unknown>) {
  const values = Object.fromEntries(
    [...clientKeys].flatMap((key) => {
      const value = row[sentryColumn(key)];
      return value == null || value === '' ? [] : [[key, value]];
    }),
  );
  if (event === 'room.bgm.playback') return bgmFields.parse(values);
  const taskId = taskIdSchema.safeParse(row.taskId).data;
  if (event === 'room.interaction.checkpoint') {
    return { ...interactionFields.parse(values), stage: interactionStage.parse(row.stage), taskId };
  }
  const facts = fields.parse(values);
  const { roomId, revision, commandId, durationMs, cause } = facts;
  switch (event) {
    case 'room.action.ready':
      return { roomId, revision, taskId };
    case 'room.action.blocked':
      return { roomId, revision, taskId, reason: facts.reason };
    case 'room.command.sent':
    case 'room.command.replayed':
      return { roomId, revision, taskId, commandId };
    case 'room.command.settled':
      return { roomId, revision, taskId, commandId, durationMs, cause, outcome: facts.outcome };
    case 'room.link.changed':
      return { roomId, phase: facts.phase, cause };
    case 'room.visibility.changed':
      return { roomId, visible: facts.visible };
    case 'room.sync.completed':
      return { roomId, revision, durationMs };
    default:
      return facts;
  }
}
const sentryResponse = z.object({
  data: z.array(
    z
      .object({
        timestamp_precise: z.union([z.number(), z.string().regex(/^\d+$/)]),
        roomCode: z.string(),
        module: z.string().nullish(),
        event: z.string().nullish(),
        message: z.string(),
        /** Sentry attaches the scope's user to every log (`Sentry.setUser`). */
        'user.id': z.string().nullish(),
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
          /** The event's id: the `offset` that continues after it. */
          $metadata: z.object({ id: z.string().regex(/^[\x21-\x7e]{1,256}$/) }),
          source: z.object({ roomCode: z.string(), msg: z.string().optional() }).passthrough(),
        }),
      ),
    }),
  }),
});

function checkpoint(
  time: number,
  event: string,
  data: Omit<z.output<typeof workerFields>, 'userId'> & {
    reason?: string | null;
    stage?: z.output<typeof interactionStage>;
    taskId?: string;
    clientBuild?: string;
  },
  userId: string | null | undefined,
) {
  return {
    ...data,
    time,
    event,
    commandId: data.commandId ? publicCommandId(data.commandId) : undefined,
    userId: userId ?? undefined,
  };
}

/**
 * The checkpoint rows only: the diagnostics module's known events, or a legacy runtime line. Sentry
 * search groups with parentheses, matches a key against a list and binds AND before OR (Sentry
 * docs「Search」).
 */
const SENTRY_CHECKPOINT_QUERY = `((module:RoomDiagnostics AND event:[${[...clientEvents].join(', ')}]) OR ${[
  ...legacyEvents.keys(),
]
  .map((message) => `message:"${message}"`)
  .join(' OR ')})`;

/** The cursor of Sentry's next page, when it has results (Sentry API「Paginating Results」). */
function sentryNextCursor(link: string | null): string | null {
  const next = link
    ?.split(',')
    .find((part) => /rel="next"/.test(part) && /results="true"/.test(part));
  return next?.match(/cursor="([^"]+)"/)?.[1] ?? null;
}

async function sentry(env: Env, window: Window, cursor: string | undefined, signal: AbortSignal) {
  const url = new URL(
    `https://sentry.io/api/0/organizations/${encodeURIComponent(env.SENTRY_LOGS_ORG)}/events/`,
  );
  url.search = new URLSearchParams({
    dataset: 'logs',
    query: [
      `roomCode:${window.roomCode}`,
      ...(window.roomId === null ? [] : [`roomId:${window.roomId}`]),
      `project:${env.SENTRY_LOGS_PROJECT}`,
      SENTRY_CHECKPOINT_QUERY,
    ].join(' '),
    start: new Date(window.from).toISOString(),
    end: new Date(window.to).toISOString(),
    sort: '-timestamp',
    per_page: String(PAGE_SIZE),
    ...(cursor === undefined ? {} : { cursor }),
  }).toString();
  for (const key of [
    'timestamp',
    'timestamp_precise',
    'roomCode',
    'module',
    'event',
    'message',
    'user.id',
    'stage',
    'taskId',
    'clientBuild',
    ...[...clientKeys].map(sentryColumn),
  ])
    url.searchParams.append('field', key);
  const response = await fetch(url, {
    signal,
    redirect: 'manual',
    headers: { Authorization: `Bearer ${env.SENTRY_LOGS_READ_TOKEN}` },
  });
  if (!response.ok) return response.status;
  const { data } = sentryResponse.parse(await response.json());
  const events = data.map((row) => {
    if (row.roomCode !== window.roomCode) throw new UnexpectedProviderRow('Another room code');
    if (window.roomId !== null && row.roomId !== window.roomId)
      throw new UnexpectedProviderRow('Another room instance');
    const event =
      row.module === 'RoomDiagnostics' && row.event && clientEvents.has(row.event)
        ? row.event
        : legacyEvents.get(row.message);
    if (!event) throw new UnexpectedProviderRow('Not a checkpoint');
    const time = count.parse(Math.round(Number(row.timestamp_precise) / 1e6));
    return checkpoint(
      time,
      event,
      row.module === 'RoomDiagnostics' && row.event === event
        ? {
            ...clientFacts(event, row),
            clientBuild:
              row.clientBuild == null || row.clientBuild === ''
                ? undefined
                : clientBuildSchema.parse(row.clientBuild),
          }
        : {},
      row['user.id'] || undefined,
    );
  });
  // `sort=-timestamp`: the last row is the oldest read.
  return {
    events,
    oldest: events.at(-1)?.time ?? null,
    next: sentryNextCursor(response.headers.get('link')),
  };
}

const CLOUDFLARE_CHECKPOINT_MESSAGES = [...serverEvents.keys()].join(',');

async function cloudflare(
  env: Env,
  window: Window,
  cursor: string | undefined,
  signal: AbortSignal,
) {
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
      // The events view pages with the top-level limit and offset (the last event's id, the next
      // page after it); `parameters.limit` only bounds grouped rows. The API takes no order for
      // events (`parameters.orderBy` only orders grouped calculations), so the newest-first order
      // the pages rely on is checked on every page below instead of assumed.
      limit: PAGE_SIZE,
      ...(cursor === undefined ? {} : { offset: cursor, offsetDirection: 'next' }),
      parameters: {
        datasets: ['cloudflare-workers'],
        filterCombination: 'and',
        filters: [
          { key: 'roomCode', operation: 'eq', type: 'string', value: window.roomCode },
          ...(window.roomId === null
            ? []
            : [{ key: 'roomId', operation: 'eq', type: 'string', value: window.roomId }]),
          {
            key: '$workers.scriptName',
            operation: 'eq',
            type: 'string',
            value: env.CLOUDFLARE_WORKER_SCRIPT_NAME,
          },
          // Set membership takes comma-separated values; no checkpoint message contains a comma.
          { key: 'msg', operation: 'in', type: 'string', value: CLOUDFLARE_CHECKPOINT_MESSAGES },
        ],
      },
    }),
  });
  if (!response.ok) return response.status;
  const { result } = cloudflareResponse.parse(await response.json());
  const rows = result.events.events;
  const events = rows.map(({ source, timestamp }, index) => {
    if (source.roomCode !== window.roomCode) throw new UnexpectedProviderRow('Another room code');
    const previous = rows[index - 1];
    if (previous !== undefined && previous.timestamp < timestamp)
      throw new UnexpectedProviderRow('Events not newest first');
    const event = source.msg === undefined ? undefined : serverEvents.get(source.msg);
    if (!event) throw new UnexpectedProviderRow('Not a checkpoint message');
    const { userId, ...data } = workerFields.parse(source);
    if (window.roomId !== null && data.roomId !== window.roomId)
      throw new UnexpectedProviderRow('Another room instance');
    return checkpoint(timestamp, event, data, userId);
  });
  // A full page may have more behind it; a short one is the last.
  return {
    events,
    oldest: events.at(-1)?.time ?? null,
    next: rows.length < PAGE_SIZE ? null : (rows.at(-1)?.$metadata.id ?? null),
  };
}

async function readSource(
  provider: 'sentry' | 'cloudflare',
  env: Env,
  window: Window,
  cursor: string | undefined,
) {
  const signal = AbortSignal.timeout(8000);
  const failure = (
    status: 'unconfigured' | 'timeout' | 'invalid' | 'unavailable' | 'denied' | 'limited',
    httpStatus?: number,
    error?: unknown,
  ) => {
    log.warn('room timeline source failed', {
      provider,
      status,
      httpStatus,
      error: error instanceof Error ? error.name : undefined,
      roomCode: window.roomCode,
      roomId: window.roomId,
      paged: cursor !== undefined,
    });
    return { status, events: [], oldest: null, next: null };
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
    const result = await (provider === 'sentry' ? sentry : cloudflare)(env, window, cursor, signal);
    if (typeof result === 'number')
      return failure(
        result === 429 ? 'limited' : result === 401 || result === 403 ? 'denied' : 'unavailable',
        result,
      );
    return { status: 'ok' as const, ...result };
  } catch (error) {
    if (signal.aborted) return failure('timeout', undefined, error);
    return failure(
      error instanceof z.ZodError ||
        error instanceof SyntaxError ||
        error instanceof UnexpectedProviderRow
        ? 'invalid'
        : 'unavailable',
      undefined,
      error,
    );
  }
}

export const roomDiagnostics: Handler<AppEnv> = async (c) => {
  const parsed = requestSchema.safeParse({ ...c.req.query(), roomCode: c.req.param('roomCode') });
  const now = Date.now();
  const to = parsed.success ? Math.min(Date.parse(parsed.data.until), now) : Number.NaN;
  const from =
    parsed.success && parsed.data.since !== undefined
      ? Math.max(now - LOOKBACK_MS, Date.parse(parsed.data.since))
      : now - LOOKBACK_MS;
  if (!parsed.success || !(from < to)) {
    return c.json(
      {
        success: false,
        reason: 'VALIDATION_ERROR',
        detail: '请输入有效的四位房间号和最近七天内的查询时间',
      },
      400,
    );
  }
  const { roomCode, source, roomId, cursor } = parsed.data;
  const window: Window = { roomCode, roomId: roomId ?? null, from, to };
  const page = await readSource(
    source === 'client' ? 'sentry' : 'cloudflare',
    c.env,
    window,
    cursor,
  );
  c.header('Cache-Control', 'no-store');
  return c.json({ ...window, source, ...page });
};
