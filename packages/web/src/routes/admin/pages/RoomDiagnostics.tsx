import { ROOM_CODE_PATTERN } from '@game-judge/game-engine/platform/protocol/roomCode';
import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';

import { Button } from '@/components/Button';
import { SegmentedChoice } from '@/components/Tabs';
import { TextField } from '@/components/TextField';
import {
  eventLabels,
  type RoomCheckpoint,
  type RoomTimeline,
} from '@/features/admin/model/roomDiagnostics';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import { fetchRoomDiagnostics } from '@/features/admin/services/adminApi';

import { AsyncBoundary, DataTable, Panel } from '../components/Primitives';

const ranges = [
  { value: '15m', label: '15 分钟' },
  { value: '1h', label: '1 小时' },
  { value: '24h', label: '24 小时' },
  { value: '7d', label: '7 天' },
] as const;
const statuses = {
  unconfigured: '未配置只读查询',
  denied: '权限不足',
  timeout: '查询超时',
  limited: '触发限流',
  invalid: '响应格式异常',
  unavailable: '查询失败',
};

function summary(name: string, source: RoomTimeline['client']) {
  if (source.status !== 'ok') return `${name}：${statuses[source.status]}`;
  return `${name}：${source.events.length} 条${source.truncated ? '（结果可能不全，请缩短时间范围）' : ''}`;
}

function utc(time: number) {
  return new Date(time).toISOString().replace('T', ' ').replace('Z', '');
}

function details(row: RoomCheckpoint) {
  return (
    [
      row.code === 1006 ? '异常断开 (1006)' : row.code,
      row.phase,
      row.cause,
      row.reason,
      row.outcome,
      row.visible == null ? null : row.visible ? '前台' : '后台',
      row.revision == null ? null : `版本 ${row.revision}`,
      row.audioBatchId == null ? null : `语音批次 ${row.audioBatchId}`,
      row.durationMs == null ? null : `${row.durationMs} ms`,
      row.isReplay ? '重放已有结果' : null,
      row.phaseChanged === undefined ? null : row.phaseChanged ? '阶段变化' : '阶段未变',
      row.shouldBroadcast === undefined ? null : row.shouldBroadcast ? '需广播' : '无需广播',
      row.delivered === undefined ? null : `投递 ${row.delivered} 个连接`,
      row.commandId,
    ]
      .filter((value) => value != null)
      .join(' · ') || '—'
  );
}

function Results({ data }: { data: RoomTimeline }) {
  const rows = [
    ...data.client.events.map((row, index) => ({ ...row, index, origin: '客户端' })),
    ...data.server.events.map((row, index) => ({ ...row, index, origin: '服务端' })),
  ].sort((a, b) => a.time - b.time);
  const groups = new Map<string | null, typeof rows>();
  for (const row of rows) {
    const key = row.roomId ?? null;
    const events = groups.get(key);
    if (events) events.push(row);
    else groups.set(key, [row]);
  }
  const failed = data.client.status !== 'ok' || data.server.status !== 'ok';
  return (
    <>
      <p role={failed ? 'alert' : 'status'}>
        #{data.roomCode} · {utc(data.from)} 至 {utc(data.to)} UTC · {summary('Sentry', data.client)}{' '}
        · {summary('Cloudflare', data.server)}
      </p>
      {failed && <p>数据源异常，请检查查询权限或稍后重试。不能据此判断玩家未操作。</p>}
      {!failed && rows.length === 0 && <p>该时段未查到可识别的事件，不代表玩家未操作。</p>}
      {Array.from(groups, ([id, events]) => {
        const label = id === null ? '实例未知（可能包含同号的不同房间）' : `房间实例 ${id}`;
        return (
          <div key={id ?? 'unknown'} className="admin-room-history">
            <strong>{label}</strong>
            <DataTable
              caption={label}
              rows={events}
              rowKey={(row) => `${row.origin}-${row.index}`}
              emptyText="没有事件"
              columns={[
                { key: 'time', label: '时间 (UTC)', render: (row) => utc(row.time) },
                { key: 'origin', label: '来源', render: (row) => row.origin },
                { key: 'event', label: '事件', render: (row) => eventLabels[row.event] },
                { key: 'details', label: '详情 / 命令 ID', render: (row) => details(row) },
              ]}
            />
          </div>
        );
      })}
    </>
  );
}

export function RoomDiagnostics() {
  const [range, setRange] = useState<(typeof ranges)[number]['value']>('24h');
  const [request, setRequest] = useState<{ roomCode: string; range: string; until: string } | null>(
    null,
  );
  const query = useQuery({
    ...adminQueryOptions('room-diagnostics', request, (signal) => {
      if (!request) throw new Error('缺少房间诊断查询条件');
      return fetchRoomDiagnostics(request.roomCode, request.range, request.until, signal);
    }),
    enabled: request !== null,
    staleTime: 0,
    gcTime: 0,
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const roomCode = form.get('roomCode');
    const end = form.get('until');
    if (typeof roomCode !== 'string' || typeof end !== 'string')
      throw new Error('缺少房间诊断表单字段');
    const until = end ? new Date(end).toISOString() : '';
    if (request?.roomCode === roomCode && request.range === range && request.until === until) {
      void query.refetch();
    } else setRequest({ roomCode, range, until });
  }
  return (
    <Panel
      title="房间诊断"
      description="查询最近 7 天的记录。操作就绪不代表玩家已看到，服务端投递不代表客户端已同步。"
    >
      <search>
        <form aria-label="房间诊断" className="admin-toolbar" onSubmit={submit}>
          <label>
            房间号（四位）
            <TextField
              name="roomCode"
              type="text"
              inputMode="numeric"
              required
              pattern={ROOM_CODE_PATTERN.source}
              autoComplete="off"
            />
          </label>
          <label>
            截止时间（本地，留空为现在）
            <TextField name="until" type="datetime-local" />
          </label>
          <SegmentedChoice
            label="向前查询"
            value={range}
            options={ranges}
            onValueChange={setRange}
          />
          <Button type="submit" variant="secondary" disabled={query.isFetching}>
            查询时间线
          </Button>
        </form>
      </search>
      {request && <AsyncBoundary query={query}>{(data) => <Results data={data} />}</AsyncBoundary>}
    </Panel>
  );
}
