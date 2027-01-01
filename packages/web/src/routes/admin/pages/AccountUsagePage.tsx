/** UTC account snapshots with explicit history navigation and no background polling. */
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';

import { Button } from '@/components/Button';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import { type AccountUsage, fetchAccountUsage } from '@/features/admin/services/accountUsageApi';

import { Meter } from '../components/Charts';
import {
  AsyncBoundary,
  formatNumber,
  PageHeading,
  Panel,
  StatTile,
} from '../components/Primitives';

function display(value: number | null) {
  return value === null ? '暂无数据' : formatNumber(value);
}

function Quota({ label, value, limit }: { label: string; value: number | null; limit: number }) {
  return (
    <Panel title={label} className="admin-span-12">
      {value === null ? (
        <p className="admin-muted">
          日限额 {formatNumber(limit)} · 数据不完整，无法估算用量、占比和剩余。
        </p>
      ) : (
        <>
          <div className="admin-stats-grid">
            <StatTile label="已用估算" value={display(value)} compact={false} />
            <StatTile label="日限额" value={display(limit)} compact={false} />
            <StatTile
              compact={false}
              label={value > limit ? '超出估算' : '剩余估算'}
              value={display(Math.abs(limit - value))}
              tone={value > limit ? 'error' : undefined}
            />
          </div>
          <Meter label={label} value={value} limit={limit} />
        </>
      )}
    </Panel>
  );
}

function Snapshot({ data }: { data: AccountUsage }) {
  return (
    <>
      <Quota
        label={data.resource === 'workers' ? 'Workers 共享请求' : 'DO 请求折算'}
        value={data.requests}
        limit={100_000}
      />
      {data.resource === 'workers' ? (
        <Panel title="请求来源" className="admin-span-12">
          <div className="admin-stats-grid">
            <StatTile label="全部 Workers" value={display(data.workerRequests)} compact={false} />
            <StatTile label="Pages Functions" value={display(data.pageRequests)} compact={false} />
            <StatTile
              label="其中：本站 API 脚本"
              value={display(data.scriptRequests)}
              compact={false}
            />
          </div>
          <p className="admin-muted">
            Workers 与 Pages Functions 共用额度。本站脚本已含在 Workers
            中，子请求、静态资源和路由样本不另加。
          </p>
          {data.overlap && (
            <p className="admin-error">两组数据存在同名脚本，无法排除重复，未合计。</p>
          )}
        </Panel>
      ) : (
        <>
          <Panel title="Durable Objects 调用明细" className="admin-span-12">
            <div className="admin-stats-grid">
              <StatTile label="原始调用" value={display(data.invocations)} compact={false} />
              <StatTile label="其中：Alarm" value={display(data.alarms)} compact={false} />
              <StatTile
                label="其中：休眠入站消息"
                value={display(data.hibernation)}
                compact={false}
              />
              <StatTile label="普通入站消息" value={display(data.inbound)} compact={false} />
            </div>
            <p className="admin-muted">
              HTTP、RPC 会话、建连和 Alarm 按调用计。先扣除调用中的休眠消息，再将两类 WebSocket
              入站消息合并按 20:1 向上取整估算。出站消息不计，长连接可能在关闭后才入账。
            </p>
            {data.unknownType && (
              <p className="admin-error">存在无法识别的调用类型，未折算请求。</p>
            )}
          </Panel>
          <Quota label="SQLite 读取行数" value={data.rowsRead} limit={5_000_000} />
          <Quota label="SQLite 写入行数" value={data.rowsWritten} limit={100_000} />
          <p className="admin-muted admin-span-12">
            DO SQLite 与 D1 分开统计。设置 Alarm 按写入一行计，触发时另计请求，无需手动累加。
          </p>
        </>
      )}
    </>
  );
}

function shiftDay(day: string, offset: number) {
  return new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10);
}

/** Key today's cache by UTC date, and load only the visible report. */
export function useAccountUsage(
  resource: AccountUsage['resource'],
  enabled = true,
  todayOnly = false,
) {
  const [params] = useSearchParams();
  const day = todayOnly ? null : params.get('day');
  const today = new Date().toISOString().slice(0, 10);
  return useQuery({
    ...adminQueryOptions('account-usage', { resource, day: day ?? today }, (signal) =>
      fetchAccountUsage(resource, day, signal),
    ),
    enabled,
  });
}

/** Daily navigation uses the server snapshot as the calendar reference. */
export function UsageView({ query }: { query: ReturnType<typeof useAccountUsage> }) {
  const [params, setParams] = useSearchParams();
  function update(value: string | null) {
    const next = new URLSearchParams(params);
    if (value === null) next.delete('day');
    else next.set('day', value);
    setParams(next, { replace: true });
  }
  return (
    <div className="admin-content admin-grid">
      {params.has('day') && (
        <div className="admin-span-12">
          <Button variant="text" onClick={() => update(null)}>
            返回今日 UTC
          </Button>
        </div>
      )}
      {query.error && (
        <p className="admin-error admin-span-12">
          请检查近 7 日 UTC 日期、Cloudflare 账号分析读取权限及查询限制。数据不完整时不显示合计。
        </p>
      )}
      <AsyncBoundary query={query}>
        {(data) => {
          const current = data.generatedAt.slice(0, 10);
          return (
            <>
              <Panel
                title={`${data.day === current ? '今日 · ' : ''}${data.day} · UTC`}
                className="admin-span-12"
                description="全账号 · 免费计划参考 · 每日 00:00 UTC 重置（北京时间 08:00）"
              >
                <div className="admin-stats-grid admin-stats-compact">
                  <Button
                    variant="secondary"
                    disabled={data.day <= shiftDay(current, -6)}
                    onClick={() => update(shiftDay(data.day, -1))}
                  >
                    前一天
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={data.day >= current}
                    onClick={() =>
                      update(data.day === shiftDay(current, -1) ? null : shiftDay(data.day, 1))
                    }
                  >
                    后一天
                  </Button>
                </div>
                <p className="admin-muted">
                  可查近 7 个 UTC 日。Cloudflare Analytics
                  可能采样、延迟或受保留期限制，缺失不代表零，不是精确账单。
                </p>
              </Panel>
              <Snapshot data={data} />
            </>
          );
        }}
      </AsyncBoundary>
    </div>
  );
}

/** Independent Durable Objects navigation destination. */
export function DurableObjectsPage() {
  const query = useAccountUsage('do');
  return (
    <>
      <PageHeading
        title="DO 用量"
        description="Durable Objects 请求与 SQLite 读写。"
        query={query}
      />
      <UsageView query={query} />
    </>
  );
}
