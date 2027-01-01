/** Overview reads only lightweight reports, not the word libraries. */
import { GAME_WORD_GAMES } from '@game-judge/game-engine/product/wordSupply';
import { useQueries, useQuery } from '@tanstack/react-query';

import { Badge } from '@/components/Badge';
import { ButtonLink } from '@/components/Button';
import { PlacedHeading } from '@/components/SectionHeading';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import {
  fetchAdminMaintenance,
  fetchAIUsage,
  fetchAnalytics,
  fetchD1Usage,
  fetchGameWordsStats,
  fetchRequestTraffic,
  fetchRooms,
  fetchStats,
  getTimeRange,
} from '@/features/admin/services/adminApi';
import { formatMaintenanceEnd } from '@/features/maintenance/maintenance';
import { gameDisplayName } from '@/games/catalog';

import { AreaChart, Meter, QuotaRing } from '../components/Charts';
import {
  AsyncBoundary,
  formatNumber,
  PageHeading,
  Panel,
  StatTile,
} from '../components/Primitives';
import { useAccountUsage } from './AccountUsagePage';
import { R2Summary, useR2Usage } from './R2UsagePage';

function shortcut(to: string, label: string) {
  return (
    <ButtonLink to={`/admin/${to}`} replace size="sm">
      {label} →
    </ButtonLink>
  );
}

function dailyReport<T>(
  key: string,
  load: (from: string, to: string, signal: AbortSignal) => Promise<T>,
) {
  return adminQueryOptions(key, { preset: 'today' }, (signal) => {
    const { from, to } = getTimeRange('today');
    return load(from, to, signal);
  });
}

function DailyUsage({
  label,
  value,
  limit,
}: {
  label: string;
  value: number | null;
  limit: number;
}) {
  return value === null ? (
    <p className="admin-muted">{label} · 数据不完整</p>
  ) : (
    <Meter label={label} value={value} limit={limit} />
  );
}

function useOverviewReports() {
  const usage = useQuery(adminQueryOptions('d1-usage', null, fetchD1Usage));
  const growth = useQuery(dailyReport('growth', fetchStats));
  const performance = useQuery(dailyReport('performance', fetchAnalytics));
  const ai = useQuery(dailyReport('ai', fetchAIUsage));
  const maintenance = useQuery(adminQueryOptions('maintenance', null, fetchAdminMaintenance));
  const workers = useAccountUsage('workers', true, true);
  const objects = useAccountUsage('do', true, true);
  const r2 = useR2Usage();
  const words = useQueries({
    queries: GAME_WORD_GAMES.map((game) =>
      adminQueryOptions('words', game, (signal) => fetchGameWordsStats(game, signal)),
    ),
  });
  const traffic = useQuery(
    adminQueryOptions('traffic', { preset: '24h' }, (signal) => {
      const range = getTimeRange('24h');
      return fetchRequestTraffic(range.from, range.to, signal);
    }),
  );
  const rooms = useQuery(
    adminQueryOptions('rooms', 1, (signal) => fetchRooms({ page: 1 }, signal)),
  );
  const all = [
    usage,
    growth,
    traffic,
    rooms,
    workers,
    objects,
    r2,
    maintenance,
    performance,
    ai,
    ...words,
  ];
  const completedUpdates = all
    .map((query) => query.dataUpdatedAt)
    .filter((updatedAt) => updatedAt > 0);
  return {
    usage,
    growth,
    traffic,
    rooms,
    workers,
    objects,
    r2,
    maintenance,
    performance,
    ai,
    words,
    status: {
      dataUpdatedAt: completedUpdates.length === 0 ? 0 : Math.min(...completedUpdates),
      isFetching: all.some((query) => query.isFetching),
    },
  };
}

type Reports = ReturnType<typeof useOverviewReports>;

/** Entry dashboard with independent error boundaries for each provider. */
export function OverviewPage() {
  const reports = useOverviewReports();
  const { growth, traffic, maintenance, performance, ai } = reports;
  return (
    <>
      <PageHeading
        title="总览"
        description="账号额度为免费计划参考，分析可能采样或延迟。"
        query={reports.status}
      />
      <div className="admin-content admin-grid">
        <Panel
          title="今天"
          description="注册与活跃按 UTC 今日统计；请求为近 24 小时。"
          className="admin-span-12"
          action={
            <div className="admin-recovery-summary">
              {shortcut('users', '用户目录')}
              {shortcut('growth', '增长详情')}
            </div>
          }
        >
          <div className="admin-overview-metrics">
            <AsyncBoundary query={growth}>
              {(data) => (
                <div className="admin-stats-grid">
                  <StatTile label="新注册" value={formatNumber(data.registered)} />
                  <StatTile label="活跃用户" value={formatNumber(data.active)} />
                </div>
              )}
            </AsyncBoundary>
            <AsyncBoundary query={traffic}>
              {(data) => (
                <div className="admin-stats-grid">
                  <StatTile
                    label="单脚本请求估算 · 24 小时"
                    value={data.platform ? formatNumber(data.platform.requests) : '暂无数据'}
                  />
                  <StatTile
                    label="Worker 错误 · 24 小时"
                    value={data.platform ? formatNumber(data.platform.errors) : '暂无数据'}
                    tone={data.platform && data.platform.errors > 0 ? 'error' : undefined}
                  />
                </div>
              )}
            </AsyncBoundary>
          </div>
        </Panel>
        <ResourcePanels {...reports} />
        <Panel
          title="近 24 小时请求"
          description="应用记录的 HTTP 请求"
          className="admin-span-7"
          action={shortcut('traffic?view=analysis', '查看请求')}
        >
          <AsyncBoundary query={traffic}>
            {(data) => <AreaChart points={data.http.series} />}
          </AsyncBoundary>
        </Panel>
        <Panel
          title="站点维护"
          className="admin-span-5"
          action={shortcut('maintenance', '维护设置')}
        >
          <AsyncBoundary query={maintenance}>
            {(data) => (
              <>
                <Badge tone={data.enabled ? 'danger' : 'success'}>
                  {data.enabled ? '维护已开启' : '维护未开启'}
                </Badge>
                {data.enabled && <p>预计恢复 · {formatMaintenanceEnd(data.endsAt)}</p>}
              </>
            )}
          </AsyncBoundary>
        </Panel>
        <Panel
          title="加载性能 · UTC 今日"
          className="admin-span-6"
          action={shortcut('performance', '性能详情')}
        >
          <AsyncBoundary query={performance}>
            {(data) => (
              <div className="admin-stats-grid">
                <StatTile label="样本数" value={formatNumber(data.totalRequests)} />
                <StatTile
                  label="平均加载"
                  value={data.totalRequests ? `${formatNumber(data.avgLoadMs)} ms` : '暂无样本'}
                />
              </div>
            )}
          </AsyncBoundary>
        </Panel>
        <Panel title="AI · UTC 今日" className="admin-span-6" action={shortcut('ai', 'AI 详情')}>
          <AsyncBoundary query={ai}>
            {(data) => (
              <div className="admin-stats-grid">
                <StatTile label="总请求" value={formatNumber(data.totalRequests)} />
                <StatTile
                  label="错误率"
                  value={data.totalRequests ? `${data.errorRate}%` : '暂无样本'}
                  tone={data.errorRate > 0 ? 'error' : undefined}
                />
              </div>
            )}
          </AsyncBoundary>
        </Panel>
        <OperationsPanels {...reports} />
      </div>
    </>
  );
}

function ResourcePanels({ workers, objects, r2, usage }: Reports) {
  const reset = new Date();
  reset.setUTCHours(24, 0, 0, 0);
  const hours = Math.ceil((reset.getTime() - Date.now()) / 3600000);
  return (
    <>
      <Panel
        title="Workers 与 Pages"
        description="账号共享请求 · UTC 今日"
        className="admin-span-6"
        action={shortcut('traffic', '请求额度')}
      >
        <AsyncBoundary query={workers}>
          {(data) =>
            data.resource === 'workers' && (
              <>
                <DailyUsage label="合计估算" value={data.requests} limit={100_000} />
                <div className="admin-stats-grid">
                  <StatTile
                    label="Workers"
                    value={
                      data.workerRequests === null ? '暂无数据' : formatNumber(data.workerRequests)
                    }
                  />
                  <StatTile
                    label="Pages Functions"
                    value={
                      data.pageRequests === null ? '暂无数据' : formatNumber(data.pageRequests)
                    }
                  />
                </div>
                {data.overlap && <p className="admin-error">脚本名称重叠，不显示合计。</p>}
              </>
            )
          }
        </AsyncBoundary>
      </Panel>
      <Panel
        title="Durable Objects"
        description="账号用量 · UTC 今日"
        className="admin-span-6"
        action={shortcut('do', 'DO 详情')}
      >
        <AsyncBoundary query={objects}>
          {(data) =>
            data.resource === 'do' && (
              <>
                <DailyUsage label="请求折算" value={data.requests} limit={100_000} />
                <DailyUsage label="SQLite 读取行数" value={data.rowsRead} limit={5_000_000} />
                <DailyUsage label="SQLite 写入行数" value={data.rowsWritten} limit={100_000} />
              </>
            )
          }
        </AsyncBoundary>
      </Panel>
      <Panel
        title="R2 本月用量"
        description="账号级 · UTC 自然月 · Standard 操作估算"
        className="admin-span-7"
        action={shortcut('r2', '查看 R2')}
      >
        <AsyncBoundary query={r2}>{(data) => <R2Summary data={data} />}</AsyncBoundary>
      </Panel>
      <Panel
        title="D1 今日用量"
        description={`账号级 · UTC 日 · 约 ${hours} 小时后重置`}
        className="admin-span-5"
        action={shortcut('d1', '查看用量')}
      >
        <AsyncBoundary query={usage}>
          {(data) => (
            <div className="admin-quota-layout">
              <QuotaRing value={data.rowsRead} limit={data.rowsReadLimit} />
              <div>
                <Meter label="读取行数" value={data.rowsRead} limit={data.rowsReadLimit} />
                <Meter label="写入行数" value={data.rowsWritten} limit={data.rowsWrittenLimit} />
                <p className="admin-muted">免费计划额度参考 · 分析数据可能延迟</p>
              </div>
            </div>
          )}
        </AsyncBoundary>
      </Panel>
    </>
  );
}

function OperationsPanels({ rooms, words }: Reports) {
  return (
    <>
      <Panel title="运营工作区" className="admin-span-7" action={shortcut('rooms', '查看房间目录')}>
        <PlacedHeading className="admin-section-title">最近房间的恢复状态</PlacedHeading>
        <AsyncBoundary query={rooms}>
          {(data) => {
            const failed = data.rooms.filter((room) => room.status === 'failed');
            return (
              <>
                <p className="admin-muted">
                  目录共 {formatNumber(data.total)} 个房间，仅检查最新 {data.rooms.length} 个。
                </p>
                {failed.length === 0 ? (
                  <div className="admin-recovery-summary">
                    <Badge tone="success">本页未发现恢复失败</Badge>
                  </div>
                ) : (
                  <ul className="admin-link-list ink-note">
                    {failed.map((room) => (
                      <li key={room.id}>
                        <ButtonLink to={`/admin/rooms?room=${room.code}`} replace size="sm">
                          #{room.code}
                        </ButtonLink>
                        <Badge tone="danger">恢复失败</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            );
          }}
        </AsyncBoundary>
      </Panel>
      <Panel title="词库管理" className="admin-span-5">
        <ul className="admin-link-list">
          {GAME_WORD_GAMES.map((game, index) => {
            const query = words[index];
            if (!query) throw new Error(`缺少词库统计查询：${game}`);
            return (
              <li key={game}>
                <ButtonLink to={`/admin/words/${game}`} replace size="sm">
                  {gameDisplayName(game)} <span aria-hidden>↗</span>
                </ButtonLink>
                <AsyncBoundary query={query}>
                  {(data) => (
                    <span>
                      在库{' '}
                      {formatNumber(data.categories.reduce((sum, item) => sum + item.active, 0))} ·{' '}
                      {data.supplyEnabled ? '可补词' : '补词关闭'}
                    </span>
                  )}
                </AsyncBoundary>
                {shortcut(`agents/${game}`, '投稿代理')}
              </li>
            );
          })}
        </ul>
      </Panel>
    </>
  );
}
