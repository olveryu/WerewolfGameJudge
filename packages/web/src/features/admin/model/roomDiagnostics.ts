/** Admin room diagnostics: the page contract and the one reading of it the panel renders. */
import { ROOM_COMMAND_KINDS } from '@game-judge/game-engine/platform/protocol/commands';
import { ROOM_REJECTION_CODES } from '@game-judge/game-engine/platform/protocol/reasons';
import { ROOM_CODE_PATTERN } from '@game-judge/game-engine/platform/protocol/roomCode';
import * as z from 'zod/mini';

import { BGM_STAGES } from '@/platform/diagnostics/roomEvents';

const EVENTS = [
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
  'room.bgm.changed',
  'room.bgm.playback',
  'room.bgm.released',
  'room.socket.closed',
  'room.protocol.mismatch',
  'room.command.decided',
  'room.command.unavailable',
  'room.state.delivery',
  'room.command.throttled',
  'room.delivery.skipped',
] as const;

const integer = z.int().check(z.nonnegative());
const bgmLabels = {
  requested: '请求播放',
  started: '播放请求成功',
  progress: '进度推进',
  stalled: '播放异常',
  recovered: '进度恢复',
  failed: '播放失败',
  paused: '切到后台暂停',
  stopped: '停止播放',
  context: '音频通道变化',
};
const ROOM_ID_PATTERN = /^[0-9a-f]{64}$/i;
const STAGES = ['mounted', 'confirm', 'guarded', 'armed', 'reading', 'resume'] as const;
const checkpoint = z
  .strictObject({
    time: integer,
    event: z.enum(EVENTS),
    roomId: z.nullish(z.string().check(z.regex(ROOM_ID_PATTERN))),
    /** The player the checkpoint belongs to (the client's Sentry user, the server's socket user). */
    userId: z.optional(z.string().check(z.minLength(1))),
    commandId: z.optional(z.uuidv4()),
    clientBuild: z.optional(z.string().check(z.regex(/^[a-f0-9]{12}$/))),
    commandKind: z.optional(z.enum(ROOM_COMMAND_KINDS)),
    rejectionCode: z.optional(z.enum(ROOM_REJECTION_CODES)),
    taskId: z.optional(z.uuidv4()),
    stage: z.optional(z.enum(STAGES)),
    revision: z.nullish(integer),
    outcome: z.nullish(
      z.enum([
        'success',
        'domainRejected',
        'rejected',
        'unavailable',
        'undelivered',
        'cancelled',
        'protocolError',
        'conflict',
      ]),
    ),
    phase: z.nullish(z.enum(['idle', 'connecting', 'syncing', 'live', 'waiting', 'closed'])),
    cause: z.nullish(
      z.enum(['offline', 'hidden', 'backoff', 'network', 'timeout', 'server', 'throttled']),
    ),
    reason: z.nullish(
      z.enum([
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
      ]),
    ),
    visible: z.nullish(z.boolean()),
    audioBatchId: z.nullish(integer),
    audioStage: z.nullish(z.enum(['loading', 'starting', 'playing'])),
    retryCount: z.nullish(integer),
    positionMs: z.nullish(integer),
    mediaReadyState: z.nullish(integer.check(z.maximum(4))),
    mediaPaused: z.nullish(z.boolean()),
    bgmStage: z.optional(z.enum(BGM_STAGES)),
    bgmTrack: z.optional(z.string().check(z.regex(/^[a-zA-Z0-9]{1,40}$/))),
    audioContextState: z.optional(
      z.enum(['running', 'suspended', 'interrupted', 'closed', 'unavailable']),
    ),
    volumePercent: z.optional(integer.check(z.maximum(100))),
    trackDurationMs: z.optional(integer),
    durationMs: z.nullish(integer),
    code: z.optional(integer),
    isReplay: z.optional(z.boolean()),
    phaseChanged: z.optional(z.boolean()),
    shouldBroadcast: z.optional(z.boolean()),
    delivered: z.optional(integer),
  })
  .check(
    z.refine((row) => {
      const interaction = row.event === 'room.interaction.checkpoint';
      if (row.event === 'room.bgm.playback') {
        if (!row.bgmStage || !row.audioContextState || row.volumePercent == null) return false;
      } else if (row.bgmStage !== undefined) return false;
      if (interaction !== (row.stage !== undefined)) return false;
      if (row.reason != null && row.event !== 'room.action.blocked') return false;
      if (interaction && (row.audioStage != null || row.commandId !== undefined)) return false;
      return (
        row.taskId === undefined ||
        interaction ||
        row.event.startsWith('room.action.') ||
        row.event === 'room.command.sent' ||
        row.event === 'room.command.replayed' ||
        row.event === 'room.command.settled'
      );
    }),
  );
const sourceStatus = z.enum([
  'ok',
  'unconfigured',
  'denied',
  'timeout',
  'limited',
  'invalid',
  'unavailable',
]);
/**
 * One page of one log source, newest rows first; `next` continues with older rows. Every row is a
 * checkpoint (the worker filters at the provider), so `oldest` is how far back the page read.
 */
export const roomDiagnosticsPageSchema = z
  .strictObject({
    roomCode: z.string().check(z.regex(ROOM_CODE_PATTERN)),
    roomId: z.nullable(z.string().check(z.regex(ROOM_ID_PATTERN))),
    from: integer,
    to: integer,
    source: z.enum(['client', 'server']),
    status: sourceStatus,
    events: z.array(checkpoint),
    /** The time of the page's oldest row; null for a page without rows. */
    oldest: z.nullable(integer),
    next: z.nullable(z.string().check(z.minLength(1))),
  })
  .check(
    z.refine((page) =>
      page.events.every(
        (row) =>
          (page.roomId === null || row.roomId == null || row.roomId === page.roomId) &&
          (page.source === 'client' ||
            (row.taskId === undefined &&
              row.stage === undefined &&
              !row.event.startsWith('room.action.'))),
      ),
    ),
  );
export type RoomDiagnosticsPage = z.output<typeof roomDiagnosticsPageSchema>;
export type RoomCheckpoint = z.output<typeof checkpoint>;
export type RoomSourceStatus = z.output<typeof sourceStatus>;
export type RoomLogSource = RoomDiagnosticsPage['source'];

/** The pages of one source read so far. */
export interface RoomSourceReading {
  /** Whether the source could be read at all: its first page's status. */
  readonly status: RoomSourceStatus;
  readonly events: readonly RoomCheckpoint[];
  /** Older rows remain behind the latest page. */
  readonly hasMore: boolean;
  /** Rows before this time are not read yet (meaningful while `hasMore`). */
  readonly readFrom: number;
}

/**
 * An earlier page that the source could not serve. It is the page request's failure, not a page:
 * the pages already read stay, and reading that page again continues from the same cursor.
 */
export class EarlierPageFailure extends Error {
  override readonly name = 'EarlierPageFailure';
  constructor(readonly status: Exclude<RoomSourceStatus, 'ok'>) {
    super(`An earlier diagnostics page failed: ${status}`);
  }
}
export interface RoomTimeline {
  readonly client: RoomSourceReading;
  readonly server: RoomSourceReading;
}

/**
 * Fold one source's pages, read newest first, into what the panel shows. Only the first page may
 * carry a failure; an earlier page that fails is an {@link EarlierPageFailure}, never a page.
 */
export function readSourcePages(pages: readonly RoomDiagnosticsPage[]): RoomSourceReading {
  const [first, ...later] = pages;
  const last = pages.at(-1);
  if (first === undefined || last === undefined)
    throw new Error('[FAIL-FAST] A log source has no page');
  if (later.some((page) => page.status !== 'ok'))
    throw new Error('[FAIL-FAST] A later diagnostics page carries a failure');
  const oldest = pages.flatMap((page) => (page.oldest === null ? [] : [page.oldest]));
  return {
    status: first.status,
    events: pages.flatMap((page) => page.events),
    hasMore: last.status === 'ok' && last.next !== null,
    readFrom: oldest.length === 0 ? first.to : Math.min(...oldest),
  };
}

const PHASE = {
  idle: '未连接',
  connecting: '连接中',
  syncing: '同步中',
  live: '已连上',
  waiting: '等待重连',
  closed: '已关闭',
} as const;
const CAUSE = {
  offline: '设备离线',
  hidden: '切到后台',
  backoff: '退避重试',
  network: '网络断开',
  timeout: '连接超时',
  server: '服务端断开',
  throttled: '被限流',
} as const;
const OUTCOME = {
  success: '成功',
  domainRejected: '被规则拒绝',
  rejected: '被拒绝',
  unavailable: '不可用',
  undelivered: '没送达',
  cancelled: '已取消',
  protocolError: '协议错误',
  conflict: '冲突',
} as const;
const BLOCK_REASON = {
  busy: '处理中',
  disabled: '不可用',
  narration: '播报中',
  pending: '等上一条命令',
  offline: '离线',
  syncing: '正在同步房间',
  connecting: '正在连接房间',
  backoff: '等待重连',
  hidden: '应用在后台',
  idle: '尚未连接',
  closed: '连接已关闭',
} as const satisfies Record<NonNullable<RoomCheckpoint['reason']>, string>;
const STAGE_NAME = {
  mounted: '操作入口已挂载',
  confirm: '已打开确认',
  guarded: '防误触首次拦截（400 毫秒内）',
  armed: '防误触保护已解除',
  reading: '正在阅读资料',
  resume: '等待房主恢复播报',
} as const;

/** A known code's Chinese name; an unknown code reads as recorded. */
function named(table: Readonly<Record<string, string>>, value: string): string {
  return Object.hasOwn(table, value) ? (table[value] ?? value) : value;
}
export const phaseName = (value: string) => named(PHASE, value);
export const causeName = (value: string) => named(CAUSE, value);
export const outcomeName = (value: string) => named(OUTCOME, value);
export const blockReasonName = (value: string) => named(BLOCK_REASON, value);

/** Link causes that are a failure, not the player's own doing (going offline, backgrounding). */
const ANOMALOUS_CAUSES: ReadonlySet<string> = new Set([
  'network',
  'timeout',
  'server',
  'throttled',
]);
/**
 * Command results that are a failure of the room. `domainRejected` (a game rule refusing the
 * action, such as not your turn) is ordinary play; `cancelled` is the player's own.
 */
const ANOMALOUS_OUTCOMES: ReadonlySet<string> = new Set([
  'rejected',
  'unavailable',
  'undelivered',
  'protocolError',
  'conflict',
]);
/** The abnormal close: the connection dropped without a Close frame. */
const ABNORMAL_CLOSURE_CODE = 1006;

/**
 * Whether a checkpoint is something that went wrong: the one rule the panel counts, filters and
 * marks by. A source that could not be read is not a checkpoint; the panel reports it apart.
 */
export function isAnomaly(row: RoomCheckpoint): boolean {
  switch (row.event) {
    case 'room.bgm.playback':
      return row.bgmStage === 'stalled' || row.bgmStage === 'failed';
    case 'room.socket.closed':
      return row.code === ABNORMAL_CLOSURE_CODE;
    case 'room.command.throttled':
    case 'room.protocol.mismatch':
    case 'room.command.unavailable':
    case 'room.command.replayed':
    case 'room.audio.stalled':
    case 'room.audio.failed':
      return true;
    case 'room.action.blocked':
      return row.reason === 'offline';
    default:
      if (row.cause != null && ANOMALOUS_CAUSES.has(row.cause)) return true;
      return row.outcome != null && ANOMALOUS_OUTCOMES.has(row.outcome);
  }
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms} 毫秒` : `${(ms / 1000).toFixed(1)} 秒`;
}

/** The checkpoint's one line: what happened, with the one fact that matters. */
export function headline(row: RoomCheckpoint): string {
  const batch = `播报 #${row.audioBatchId ?? '?'}`;
  const outcome = row.outcome == null ? '未知' : outcomeName(row.outcome);
  switch (row.event) {
    case 'room.link.changed': {
      const phase = row.phase == null ? '未知' : phaseName(row.phase);
      return row.cause == null ? `连接：${phase}` : `连接：${phase}（${causeName(row.cause)}）`;
    }
    case 'room.visibility.changed':
      return row.visible == null ? '页面可见性未知' : row.visible ? '回到前台' : '切到后台';
    case 'room.sync.completed':
      return row.durationMs == null ? '已同步' : `已同步 · ${formatDuration(row.durationMs)}`;
    case 'room.command.sent':
      return '发出命令';
    case 'room.command.replayed':
      return '命令重发';
    case 'room.command.settled':
      return `命令结果：${outcome}`;
    case 'room.command.decided':
      return `服务端判定：${outcome}${row.isReplay ? '（重放）' : ''}`;
    case 'room.action.ready':
      return '可以操作';
    case 'room.action.blocked':
      return `操作受阻（${row.reason == null ? '未知' : blockReasonName(row.reason)}）`;
    case 'room.interaction.checkpoint':
      return row.stage === undefined ? '交互阶段未知' : STAGE_NAME[row.stage];
    case 'room.audio.started':
      return `${batch} 开始准备`;
    case 'room.audio.playbackStarted':
      return `${batch} 已开始播放`;
    case 'room.audio.interrupted':
      return `${batch} 切到后台，暂停播报`;
    case 'room.audio.stalled':
    case 'room.audio.failed': {
      const stages = { loading: '加载', starting: '启动', playing: '播放' };
      const stage = row.audioStage == null ? '' : stages[row.audioStage];
      return `${batch} ${stage}${row.event === 'room.audio.stalled' ? '停滞' : '失败'}`;
    }
    case 'room.audio.retryRequested':
      return `${batch} 房主重试`;
    case 'room.audio.recovered':
      return `${batch} 重试后已确认`;
    case 'room.audio.completed':
      return row.durationMs == null
        ? `${batch} 播完`
        : `${batch} 播完 · ${formatDuration(row.durationMs)}`;
    case 'room.audio.ackRequested':
      return `${batch} 请求确认`;
    case 'room.audio.acknowledged':
      return `${batch} 已确认`;
    case 'room.bgm.playback':
      return `背景音乐 · ${row.bgmStage && bgmLabels[row.bgmStage]}`;
    case 'room.bgm.changed':
      return '背景音乐变化';
    case 'room.bgm.released':
      return '背景音乐释放';
    case 'room.socket.closed':
      return row.code === ABNORMAL_CLOSURE_CODE
        ? `连接异常断开 ${ABNORMAL_CLOSURE_CODE}`
        : `连接关闭 ${row.code ?? ''}`;
    case 'room.command.unavailable':
      return '命令不可用';
    case 'room.protocol.mismatch':
      return '页面协议版本不匹配，需刷新页面';
    case 'room.state.delivery':
      return row.delivered == null ? '推送状态' : `推送状态 → ${row.delivered} 个连接`;
    case 'room.command.throttled':
      return '命令被限流';
    case 'room.delivery.skipped':
      return '跳过推送（连接已离开）';
  }
}

/** Rows this close to an entry's first row can join it. */
const GROUP_WINDOW_MS = 2000;

export interface TimelineRow extends RoomCheckpoint {
  readonly lane: RoomLogSource;
  readonly key: string;
}
export interface TimelineEntry {
  readonly key: string;
  readonly rows: readonly TimelineRow[];
  readonly anomaly: boolean;
  /** `people`: one thing for several players at once; `steps`: one player's burst of steps. */
  readonly kind: 'single' | 'people' | 'steps';
}

/** A specific pause produces a second, generic readiness event in the same task and revision. */
export function isPauseCompanion(pause: TimelineRow, block: TimelineRow) {
  return (
    block.event === 'room.action.blocked' &&
    pause.roomId != null &&
    pause.roomId === block.roomId &&
    pause.userId !== undefined &&
    pause.userId === block.userId &&
    pause.taskId !== undefined &&
    pause.taskId === block.taskId &&
    pause.revision === block.revision &&
    ((pause.stage === 'reading' && block.reason === 'disabled') ||
      (pause.stage === 'resume' && block.reason === 'narration'))
  );
}

/** The first anomaly, else the last step with its most specific pause reason. */
export function leadRow(entry: TimelineEntry): TimelineRow {
  const row = entry.rows.find(isAnomaly) ?? entry.rows.at(-1);
  if (row === undefined) throw new Error('[FAIL-FAST] An empty timeline entry');
  const previous = entry.rows.at(-2);
  if (previous && isPauseCompanion(previous, row)) return previous;
  return row;
}

/**
 * Both sources' rows in time order. Within {@link GROUP_WINDOW_MS} of an entry's first row and in
 * the same room instance, the same headline of one source for another player joins it (`people`),
 * and the same player's next row of the same source joins it (`steps`).
 */
export function buildEntries(timeline: RoomTimeline, player?: string): TimelineEntry[] {
  const rows = timelineRows(timeline, player);
  const entries: TimelineEntry[] = [];
  for (const row of rows) {
    const last = entries.at(-1);
    const head = last?.rows[0];
    if (last !== undefined && head !== undefined) {
      const close =
        row.time - head.time <= GROUP_WINDOW_MS &&
        head.roomId === row.roomId &&
        head.taskId === row.taskId &&
        (row.taskId === undefined || head.userId === row.userId);
      const samePeople =
        last.kind !== 'steps' &&
        head.lane === row.lane &&
        headline(head) === headline(row) &&
        !last.rows.some((other) => other.userId === row.userId);
      const sameSteps =
        last.kind !== 'people' &&
        row.userId !== undefined &&
        head.userId === row.userId &&
        head.lane === row.lane;
      if (close && (samePeople || sameSteps)) {
        entries[entries.length - 1] = {
          ...last,
          rows: [...last.rows, row],
          anomaly: last.anomaly || isAnomaly(row),
          kind: samePeople ? 'people' : 'steps',
        };
        continue;
      }
    }
    entries.push({ key: row.key, rows: [row], anomaly: isAnomaly(row), kind: 'single' });
  }
  return entries;
}

/** Reverse newest-first pages before the stable time sort, including ties across page boundaries. */
export function timelineRows(timeline: RoomTimeline, player?: string): TimelineRow[] {
  const laneRows = (lane: RoomLogSource) =>
    timeline[lane].events
      .map((row, index) => ({ ...row, lane, key: `${lane}-${index}` }))
      .reverse();
  return [...laneRows('client'), ...laneRows('server')]
    .filter((row) => player === undefined || row.userId === player)
    .sort((a, b) => a.time - b.time);
}

/** An entry in its place on the list: what separates it from the entry shown above it. */
export interface PlacedEntry {
  readonly entry: TimelineEntry;
  /** The entry's first row: where it sits in time. */
  readonly head: TimelineRow;
  /** The calendar day differs from the entry above (or it is the first). */
  readonly dayDivider: boolean;
  /** It belongs to another room instance than the entry above (a reused code). */
  readonly instanceChanged: boolean;
  /** Milliseconds since the entry above ended, on the same day; 0 otherwise. */
  readonly gap: number;
}

/** Places the shown entries in order, `dayOf` naming each time's calendar day in the shown zone. */
export function placeEntries(
  entries: readonly TimelineEntry[],
  dayOf: (time: number) => string,
): PlacedEntry[] {
  const placed: PlacedEntry[] = [];
  let previous: { day: string; end: number; roomId: string | null } | null = null;
  for (const entry of entries) {
    const head = entry.rows[0];
    const last = entry.rows.at(-1);
    if (head === undefined || last === undefined) {
      throw new Error('[FAIL-FAST] An empty timeline entry');
    }
    const day = dayOf(head.time);
    const dayDivider = previous === null || day !== previous.day;
    placed.push({
      entry,
      head,
      dayDivider,
      instanceChanged: previous !== null && (head.roomId ?? null) !== previous.roomId,
      gap: previous === null || dayDivider ? 0 : head.time - previous.end,
    });
    previous = { day, end: last.time, roomId: head.roomId ?? null };
  }
  return placed;
}
