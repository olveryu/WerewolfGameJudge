import './RoomTimeline.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
/**
 * A room's diagnostic timeline in the record detail panel (`PanelDialog presentation="side"`),
 * opened from a room row (that instance from its creation) or by code (a room that may be gone).
 * Both log sources page back on demand; what counts as an anomaly is `isAnomaly` alone.
 */
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { PanelDialog } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { OptionSelect } from '@/components/Select';
import { isSheetDocked } from '@/components/sheetSize';
import type { AdminRoomPlayer } from '@/features/admin/model/adminContracts';
import {
  blockReasonName,
  buildEntries,
  causeName,
  EarlierPageFailure,
  formatDuration,
  headline,
  leadRow,
  outcomeName,
  phaseName,
  placeEntries,
  readSourcePages,
  type RoomLogSource,
  type RoomSourceReading,
  type RoomSourceStatus,
  type RoomTimeline,
  type TimelineRow,
} from '@/features/admin/model/roomDiagnostics';
import { inspectRoomTasks } from '@/features/admin/model/roomTaskHistory';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import {
  fetchRoomDiagnosticsPage,
  fetchRoomPlayers,
  type RoomDiagnosisTarget,
} from '@/features/admin/services/adminApi';
import { gameDisplayName } from '@/games/catalog';
import { TESTIDS } from '@/testids';
import { useViewportWidth } from '@/theme/windowClass';
import { handleError } from '@/utils/errorPipeline';
import { log } from '@/utils/logger';

import { AsyncBoundary, StatTile } from '../components/Primitives';

const timelineLog = log.extend('AdminRoomTimeline');

const SOURCE_FAILURE: Record<Exclude<RoomSourceStatus, 'ok'>, string> = {
  unconfigured: '未配置只读查询',
  denied: '没有查询权限',
  timeout: '查询超时',
  limited: '被限流',
  invalid: '返回格式异常',
  unavailable: '查询失败',
};
const SOURCE_NAME: Record<RoomLogSource, string> = { client: '客户端', server: '服务端' };
/** A silence longer than this is marked between rows. */
const QUIET_GAP_MS = 60_000;
const BEIJING = 'Asia/Shanghai';

type TimeFormat = ReturnType<typeof timeFormat>;

function timeFormat(timeZone: string | undefined) {
  return {
    time: new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }),
    day: new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      month: 'long',
      day: 'numeric',
      weekday: 'short',
    }),
  };
}

function zoneName(timeZone: string | undefined): string {
  if (timeZone === BEIJING) return '北京时间';
  const name = new Intl.DateTimeFormat('zh-CN', { timeZoneName: 'long' })
    .formatToParts(new Date())
    .find((part) => part.type === 'timeZoneName')?.value;
  return name === undefined ? '本地时间' : `本地 · ${name}`;
}

function formatGap(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return minutes === 0 ? `${seconds} 秒` : `${minutes} 分 ${seconds} 秒`;
}

/** The first page's cursor: none, the source reads from `until` back. */
const FIRST_PAGE: string | null = null;

/**
 * One source's pages from `until` back; each page continues from the last one's `next`. A first
 * page that fails is shown as the source's failure; an earlier page that fails is the page
 * request's error (`isFetchNextPageError`), so the pages read stay and fetching the next page again
 * retries the same cursor.
 */
function useSourcePages(target: RoomDiagnosisTarget, source: RoomLogSource, until: string) {
  const query = useInfiniteQuery({
    queryKey: ['admin', 'room-diagnosis', target, source, until],
    queryFn: async ({ pageParam, signal }) => {
      const page = await fetchRoomDiagnosticsPage(target, source, until, pageParam, signal);
      if (pageParam !== FIRST_PAGE && page.status !== 'ok')
        throw new EarlierPageFailure(page.status);
      return page;
    },
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page) => (page.status === 'ok' ? (page.next ?? undefined) : undefined),
    // Each opening reads afresh up to its own moment.
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    select: (data) => readSourcePages(data.pages),
  });
  const earlierError = query.isFetchNextPageError ? query.error : null;
  useEffect(() => {
    if (earlierError !== null)
      timelineLog.warn(
        'Earlier diagnostics page failed',
        {
          source,
          roomCode: target.roomCode,
          status: earlierError instanceof EarlierPageFailure ? earlierError.status : 'request',
        },
        earlierError,
      );
  }, [earlierError, source, target.roomCode]);
  return {
    query,
    /** Why the latest earlier page could not be read; null while none failed. */
    earlierFailure:
      earlierError === null
        ? null
        : earlierError instanceof EarlierPageFailure
          ? SOURCE_FAILURE[earlierError.status]
          : earlierError.message,
    /** The first page's state: an earlier page's failure is not the reading's. */
    boundary: {
      data: query.data,
      error: earlierError === null ? query.error : null,
      isPending: query.isPending,
      isFetching: query.isFetching,
      refetch: query.refetch,
    },
  };
}

interface DiagnosisRoom {
  readonly gameType: GameType;
  readonly participantCount: number;
  readonly createdAt: string;
}

/** Open the selected room's timeline as a phone page or a desktop detail panel. */
export function RoomTimelinePanel({
  target,
  room,
  open,
  onClose,
  onExitComplete,
}: {
  readonly target: RoomDiagnosisTarget;
  /** The room row it was opened from; null when looked up by code (the room may be gone). */
  readonly room: DiagnosisRoom | null;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onExitComplete: () => void;
}) {
  // Every page of this opening ends at the moment it opened.
  const [until] = useState(() => new Date().toISOString());
  const client = useSourcePages(target, 'client', until);
  const server = useSourcePages(target, 'server', until);
  const players = useQuery({
    ...adminQueryOptions('room-players', target.roomCode, (signal) =>
      fetchRoomPlayers(target.roomCode, signal),
    ),
    enabled: room !== null,
  });
  const phone = isSheetDocked(useViewportWidth());
  const [beijing, setBeijing] = useState(false);
  const format = timeFormat(beijing ? BEIJING : undefined);
  const created = room === null ? null : new Date(room.createdAt);
  return (
    <PanelDialog
      open={open}
      title="房间诊断"
      height={phone ? 'page' : 'expandable'}
      presentation={phone ? 'sheet' : 'side'}
      unsavedChanges={null}
      onClose={onClose}
      onExitComplete={onExitComplete}
      closeLabel="关闭房间诊断"
      testId={TESTIDS.adminRoomDiagnosis}
      footer={null}
    >
      <div className="admin-timeline-room">
        <strong>
          #{target.roomCode} · {room === null ? '按房号查询' : gameDisplayName(room.gameType)}
        </strong>
        {room !== null && <strong>{room.participantCount} 人</strong>}
        <span>
          {created === null
            ? '近 7 天，可能包含同号的其他房间'
            : `${format.day.format(created)} · ${format.time.format(created).slice(0, 5)} ${beijing ? '北京时间' : '本地时间'}建房`}
        </span>
      </div>
      <AsyncBoundary query={client.boundary}>
        {(clientReading) => (
          <AsyncBoundary query={server.boundary}>
            {(serverReading) => (
              <TimelineBody
                beijing={beijing}
                setBeijing={setBeijing}
                timeline={{ client: clientReading, server: serverReading }}
                earlierFailures={{
                  client: client.earlierFailure,
                  server: server.earlierFailure,
                }}
                players={players.data?.players ?? null}
                reread={() =>
                  Promise.all(
                    [client.query, server.query]
                      .filter((query) => query.data?.status !== 'ok')
                      .map((query) => query.refetch()),
                  )
                }
                readEarlier={() => {
                  const sources = [client.query, server.query];
                  // A failed earlier page is retried alone: the healthy source stays where it is.
                  const failed = sources.filter((query) => query.isFetchNextPageError);
                  return Promise.all(
                    (failed.length > 0 ? failed : sources.filter((query) => query.hasNextPage)).map(
                      (query) => query.fetchNextPage(),
                    ),
                  );
                }}
              />
            )}
          </AsyncBoundary>
        )}
      </AsyncBoundary>
    </PanelDialog>
  );
}

function TimelineBody({
  beijing,
  setBeijing,
  timeline,
  earlierFailures,
  players,
  reread,
  readEarlier,
}: {
  readonly beijing: boolean;
  readonly setBeijing: (value: boolean) => void;
  readonly timeline: RoomTimeline;
  /** Per source, why its latest earlier page could not be read. */
  readonly earlierFailures: Readonly<Record<RoomLogSource, string | null>>;
  readonly players: readonly AdminRoomPlayer[] | null;
  /** Read the failed sources again from the start. */
  readonly reread: () => Promise<unknown>;
  /** Read the failed earlier page again, or else the next older page of every source that has one. */
  readonly readEarlier: () => Promise<unknown>;
}) {
  const keys = useKeyGroup('房间诊断');
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [player, setPlayer] = useState('all');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const selected = player === 'all' ? undefined : player;
  const entries = buildEntries(timeline, selected);
  const tasks = inspectRoomTasks(timeline, selected).filter(
    (task) => !onlyAnomalies || task.anomaly,
  );
  const anomalies = entries.filter((entry) => entry.anomaly).length;
  const sources = [
    ['client', timeline.client],
    ['server', timeline.server],
  ] as const;
  const userIds = [
    ...new Set(
      [...timeline.client.events, ...timeline.server.events].flatMap((row) =>
        row.userId === undefined ? [] : [row.userId],
      ),
    ),
  ];
  const nameOf = (userId: string) => {
    const known = players?.find((candidate) => candidate.userId === userId);
    if (known === undefined) return `玩家 ${userId.slice(-6)}`;
    return known.displayName ?? '匿名玩家';
  };
  const shown = entries.filter((entry) => !onlyAnomalies || entry.anomaly);
  const zone = beijing ? BEIJING : undefined;
  const format = timeFormat(zone);
  const failed = sources.flatMap(([source, reading]) =>
    reading.status === 'ok' ? [] : [`${SOURCE_NAME[source]}日志${SOURCE_FAILURE[reading.status]}`],
  );
  const partial = sources.filter(([, reading]) => reading.hasMore);
  // Before the latest point any partial source has read back to, the timeline is not complete.
  const readFrom = Math.max(...partial.map(([, reading]) => reading.readFrom));
  const earlierFailed = partial.flatMap(([source]) => {
    const reason = earlierFailures[source];
    return reason === null ? [] : [`${SOURCE_NAME[source]}更早的记录${reason}`];
  });
  const placed = placeEntries(shown, (time) => format.day.format(new Date(time)));
  return (
    <KeyGroupProvider group={keys}>
      <div className="admin-timeline">
        <search className="admin-timeline-filters" aria-label="筛选诊断记录">
          {userIds.length > 0 && (
            <div className="admin-timeline-player">
              <OptionSelect
                label="玩家"
                name="诊断玩家"
                value={player}
                onChange={setPlayer}
                options={[
                  { value: 'all', label: '全部玩家' },
                  ...userIds.map((userId) => ({ value: userId, label: nameOf(userId) })),
                ]}
              />
            </div>
          )}
          <Pressable
            data-testid={TESTIDS.adminRoomTimelineAnomaliesOnly}
            aria-pressed={onlyAnomalies}
            disabled={anomalies === 0 && !onlyAnomalies}
            onClick={() => setOnlyAnomalies(!onlyAnomalies)}
          >
            <span className="admin-timeline-exceptions">
              <span className={onlyAnomalies ? 'ink-circle' : undefined}>只看异常 {anomalies}</span>
            </span>
          </Pressable>
        </search>
        <div className="admin-timeline-legend">
          {sources.map(([source, reading]) => (
            <div className="admin-timeline-source" key={source}>
              <span className="admin-timeline-dot" data-lane={source} aria-hidden />
              <SourceStat label={SOURCE_NAME[source]} reading={reading} />
            </div>
          ))}
          <Pressable aria-pressed={beijing} onClick={() => setBeijing(!beijing)}>
            <span className="admin-timeline-zone">
              <span className={beijing ? 'ink-circle' : undefined}>北京时间</span>
            </span>
          </Pressable>
        </div>
        {failed.length > 0 && (
          <div
            role="alert"
            className="admin-error-box admin-timeline-source-alert"
            data-testid={TESTIDS.adminRoomTimelineSourceAlert}
          >
            <div>
              <strong className="reading-tags">
                {failed.map((source) => (
                  <span key={source}>{source}</span>
                ))}
              </strong>
              <p>
                {failed.length === sources.length
                  ? '两边都没读到，下面没有记录，不代表玩家没操作。'
                  : '下面只有另一边的记录，看不到的不代表玩家没操作。'}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              submit={{ key: 'reread', label: '重新读取失败的日志', action: reread }}
            >
              重试
            </Button>
          </div>
        )}
        {partial.length > 0 && (
          <div className="admin-timeline-more" data-testid={TESTIDS.adminRoomTimelineMore}>
            <p
              className="admin-timeline-note"
              data-tone={earlierFailed.length > 0 ? 'error' : 'warning'}
              role={earlierFailed.length > 0 ? 'alert' : undefined}
            >
              {earlierFailed.map((source) => (
                <strong key={source}>{source} </strong>
              ))}
              {partial.map(([source]) => (
                <span key={source}>{SOURCE_NAME[source]} </span>
              ))}
              {format.time.format(new Date(readFrom))} 之前的还没读取
            </p>
            <Button
              variant="text"
              size="sm"
              data-testid={TESTIDS.adminRoomTimelineLoadEarlier}
              submit={{
                key: 'earlier',
                label: earlierFailed.length > 0 ? '重新读取失败的这一页' : '加载更早的记录',
                action: readEarlier,
              }}
            >
              {earlierFailed.length > 0 ? '重试这一页' : '加载更早'}
            </Button>
          </div>
        )}
        {tasks.length > 0 && (
          <TaskHistory
            tasks={tasks}
            nameOf={nameOf}
            format={format}
            incomplete={failed.length > 0 || partial.length > 0}
          />
        )}
        {shown.length === 0 ? (
          <p className="admin-empty admin-timeline-empty">
            {entries.length === 0
              ? '这段时间没查到可识别的记录，不代表玩家没操作。'
              : '没有符合筛选的记录。'}
          </p>
        ) : (
          <ol
            className="admin-timeline-list"
            aria-label="诊断时间线"
            data-testid={TESTIDS.adminRoomTimeline}
          >
            {placed.map(({ entry, head, dayDivider, instanceChanged, gap }) => {
              const shownRow = leadRow(entry);
              const date = new Date(head.time);
              const expanded = openKey === entry.key;
              const who = [
                ...new Set(entry.rows.flatMap((row) => (row.userId ? [row.userId] : []))),
              ];
              return (
                <li key={entry.key} className="admin-timeline-item">
                  {(dayDivider || instanceChanged) && (
                    <div className="admin-timeline-day">
                      <span>{format.day.format(date)}</span>
                      <span>{instanceChanged ? '另一个同号房间' : zoneName(zone)}</span>
                    </div>
                  )}
                  {!onlyAnomalies && player === 'all' && gap > QUIET_GAP_MS && (
                    <div className="admin-timeline-gap">{formatGap(gap)}没有记录</div>
                  )}
                  <div
                    className="admin-timeline-row"
                    data-anomaly={entry.anomaly || undefined}
                    data-lane={head.lane}
                    data-expanded={expanded || undefined}
                  >
                    <Disclosure
                      variant="header"
                      customMarker
                      name={null}
                      testId={TESTIDS.adminRoomTimelineToggle(entry.anomaly ? 'anomaly' : 'normal')}
                      open={expanded}
                      onOpenChange={(open) => setOpenKey(open ? entry.key : null)}
                      header={() => (
                        <span className="admin-timeline-row-main">
                          <time className="admin-timeline-time" dateTime={date.toISOString()}>
                            {format.time.format(date)}
                          </time>
                          <span
                            className="admin-timeline-dot"
                            data-lane={shownRow.lane}
                            aria-hidden="true"
                          />
                          <span className="admin-timeline-text">
                            <span className="admin-timeline-headline">
                              <span className="visually-hidden">
                                {SOURCE_NAME[shownRow.lane]} ·{' '}
                              </span>
                              {entry.anomaly && (
                                <strong className="admin-timeline-anomaly">异常</strong>
                              )}
                              {headline(shownRow)}
                              {entry.kind !== 'single' && (
                                <span className="admin-timeline-count">
                                  {' '}
                                  · {entry.rows.length} {entry.kind === 'people' ? '人' : '条'}
                                </span>
                              )}
                            </span>
                            {who.length > 0 && (
                              <span className="admin-timeline-who">
                                {who.map((userId) => (
                                  <span key={userId}>
                                    <bdi>{nameOf(userId)}</bdi>
                                  </span>
                                ))}
                              </span>
                            )}
                          </span>
                          <InkIcon name="down" className="admin-timeline-marker" />
                        </span>
                      )}
                    >
                      {expanded && <RowDetails rows={entry.rows} nameOf={nameOf} format={format} />}
                    </Disclosure>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <p className="admin-timeline-note">
          挂载或可以操作不代表玩家已看到，推送不代表手机已同步。缺少实例、玩家或任务关联的记录只看时间线，不能据此判断卡死。
        </p>
      </div>
    </KeyGroupProvider>
  );
}

function TaskHistory({
  tasks,
  nameOf,
  format,
  incomplete,
}: {
  readonly tasks: ReturnType<typeof inspectRoomTasks>;
  readonly nameOf: (userId: string) => string;
  readonly format: TimeFormat;
  readonly incomplete: boolean;
}) {
  const suspects = tasks.filter((task) => task.suspect).length;
  return (
    <div className="admin-timeline-tasks" role="group" aria-label="玩家操作排查">
      <strong>
        玩家操作排查 · {tasks.length} 项{suspects > 0 ? ` · 疑似卡点 ${suspects} 项` : ''}
      </strong>
      <p className="admin-timeline-note">
        {incomplete ? '日志尚不完整。' : ''}仅显示已读记录，不代表实时状态。两端时钟可能不同，按命令
        ID 核对裁决。
      </p>
      {tasks.map((task) => {
        const date = new Date(task.last.time);
        return (
          <div className="admin-timeline-task" key={task.key}>
            <Disclosure
              variant="header"
              name={null}
              testId={null}
              defaultOpen={false}
              header={() => (
                <span className="admin-timeline-task-summary">
                  <strong>
                    <bdi>{nameOf(task.userId)}</bdi> · 任务 {task.taskId.slice(-8)}
                  </strong>
                  <span className="admin-timeline-note">
                    实例 {task.roomId.slice(-8)} ·{' '}
                    <time dateTime={date.toISOString()}>
                      {format.day.format(date)} {format.time.format(date)}
                    </time>
                  </span>
                  {task.gate && <span>{task.gate}</span>}
                  <span>客户端最后记录：{task.lastHeadline}</span>
                  {task.results.map((result) => (
                    <span key={result.commandId} data-tone={result.suspect ? 'error' : undefined}>
                      命令 {result.commandId.slice(-8)} · {result.text}
                    </span>
                  ))}
                  {task.ambiguous && <span>命令归属不唯一，未关联服务端记录</span>}
                </span>
              )}
            >
              <p className="admin-timeline-note admin-timeline-mono">
                玩家尾号 <bdi>{task.userId.slice(-6)}</bdi> · 房间实例 {task.roomId} · 任务 ID{' '}
                {task.taskId}
              </p>
              <TaskEvidence label="操作与确认过程" rows={task.client} format={format} />
              {task.server.length > 0 && (
                <TaskEvidence label="关联的服务端记录" rows={task.server} format={format} />
              )}
            </Disclosure>
          </div>
        );
      })}
    </div>
  );
}

function TaskEvidence({
  rows,
  label,
  format,
}: {
  readonly rows: readonly TimelineRow[];
  readonly label: string;
  readonly format: TimeFormat;
}) {
  return (
    <>
      <strong>{label}</strong>
      <ol aria-label={label}>
        {rows.map((row) => {
          const date = new Date(row.time);
          return (
            <li key={row.key}>
              <time dateTime={date.toISOString()}>
                {format.time.format(date)}.{String(date.getMilliseconds()).padStart(3, '0')}
              </time>
              {' · '}
              {headline(row)}
              {row.revision != null && ` · 版本 ${row.revision}`}
              {row.cause && ` · ${causeName(row.cause)}`}
              {row.commandId && <span className="admin-timeline-mono"> · {row.commandId}</span>}
            </li>
          );
        })}
      </ol>
    </>
  );
}

function SourceStat({
  label,
  reading,
}: {
  readonly label: string;
  readonly reading: RoomSourceReading;
}) {
  if (reading.status !== 'ok') return <StatTile label={label} value="查不到" tone="error" />;
  return <StatTile label={label} value={reading.events.length} partial={reading.hasMore} />;
}

function RowDetails({
  rows,
  nameOf,
  format,
}: {
  readonly rows: readonly TimelineRow[];
  readonly nameOf: (userId: string) => string;
  readonly format: TimeFormat;
}) {
  async function copy(commandId: string) {
    try {
      await navigator.clipboard.writeText(commandId);
    } catch (cause: unknown) {
      handleError(cause, { label: '复制命令 ID', logger: timelineLog });
    }
  }
  return (
    <div className="admin-timeline-details">
      {rows.map((row) => {
        const facts: [string, string][] = [];
        if (rows.length > 1)
          facts.push(['时间', format.time.format(new Date(row.time))], ['内容', headline(row)]);
        facts.push(
          ['来源', row.lane === 'client' ? '客户端（Sentry）' : '服务端（Cloudflare）'],
          ['事件', row.event],
        );
        if (rows.length > 1 && row.userId !== undefined) facts.push(['玩家', nameOf(row.userId)]);
        if (row.phase != null) facts.push(['连接阶段', phaseName(row.phase)]);
        if (row.cause != null) facts.push(['原因', causeName(row.cause)]);
        if (row.reason != null) facts.push(['受阻原因', blockReasonName(row.reason)]);
        if (row.stage !== undefined) facts.push(['交互阶段', headline(row)]);
        if (row.taskId !== undefined) facts.push(['任务 ID', row.taskId]);
        if (row.roomId != null) facts.push(['房间实例', row.roomId]);
        if (row.outcome != null) facts.push(['结果', outcomeName(row.outcome)]);
        if (row.clientBuild) facts.push(['前端构建', row.clientBuild]);
        if (row.commandKind) facts.push(['命令类别', row.commandKind]);
        if (row.rejectionCode) facts.push(['拒绝原因码', row.rejectionCode]);
        if (row.code !== undefined) facts.push(['关闭码', String(row.code)]);
        if (row.revision != null) facts.push(['版本', String(row.revision)]);
        if (row.audioBatchId != null) facts.push(['语音批次', String(row.audioBatchId)]);
        if (row.retryCount != null && row.retryCount > 0)
          facts.push(['重试次数', String(row.retryCount)]);
        if (row.bgmTrack) facts.push(['背景曲目', row.bgmTrack]);
        if (row.audioContextState) facts.push(['音频通道', row.audioContextState]);
        if (row.volumePercent != null) facts.push(['音乐音量', `${row.volumePercent}%`]);
        if (row.positionMs != null) facts.push(['播放位置', formatDuration(row.positionMs)]);
        if (row.trackDurationMs != null)
          facts.push(['曲目时长', formatDuration(row.trackDurationMs)]);
        if (row.mediaReadyState != null) facts.push(['媒体就绪状态', String(row.mediaReadyState)]);
        if (row.mediaPaused != null) facts.push(['媒体暂停', row.mediaPaused ? '是' : '否']);
        if (row.durationMs != null)
          facts.push([
            row.audioStage == null ? '耗时' : '未推进时间',
            formatDuration(row.durationMs),
          ]);
        if (row.visible != null) facts.push(['页面', row.visible ? '前台' : '后台']);
        if (row.isReplay) facts.push(['重放', '重放已有结果']);
        if (row.phaseChanged !== undefined)
          facts.push(['阶段', row.phaseChanged ? '有变化' : '没变']);
        if (row.shouldBroadcast !== undefined)
          facts.push(['广播', row.shouldBroadcast ? '需要' : '不需要']);
        if (row.delivered !== undefined) facts.push(['投递', `${row.delivered} 个连接`]);
        const { commandId } = row;
        return (
          <dl key={row.key} className="admin-timeline-facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className={label === '事件' ? 'admin-timeline-code' : undefined}>{value}</dd>
              </div>
            ))}
            {commandId !== undefined && (
              <div className="admin-timeline-command">
                <dt>命令 ID</dt>
                <dd className="admin-timeline-mono">{commandId}</dd>
                <IconButton
                  size="sm"
                  variant="plain"
                  label="复制命令 ID"
                  icon={<InkIcon name="copy" />}
                  submit={{
                    key: `copy-${row.key}`,
                    label: '复制命令 ID',
                    action: () => copy(commandId),
                  }}
                />
              </div>
            )}
            {row.userId !== undefined && (
              <div>
                <dt>用户 ID</dt>
                <dd className="admin-timeline-mono">{row.userId}</dd>
              </div>
            )}
          </dl>
        );
      })}
    </div>
  );
}
