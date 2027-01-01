import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';

import { SegmentedChoice } from '@/components/Tabs';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import { fetchR2Usage, type R2Usage } from '@/features/admin/services/r2UsageApi';

import { Meter } from '../components/Charts';
import {
  AsyncBoundary,
  formatNumber,
  PageHeading,
  Panel,
  StatTile,
} from '../components/Primitives';

const ranges = [
  { value: 'month', label: '本月' },
  { value: '24h', label: '近 24 小时' },
  { value: '7d', label: '近 7 天' },
] as const;
const quotas = [
  { key: 'a', label: 'Class A', limit: 1_000_000, cents: 450 },
  { key: 'b', label: 'Class B', limit: 10_000_000, cents: 36 },
] as const;
const roles = new Map([
  ['werewolf-public-maintenance', '维护'],
  ['werewolf-game-media', '游戏媒体'],
  ['werewolf-avatars', '头像'],
]);

/** Share the same monthly snapshot between overview and detail. */
export function useR2Usage(range = 'month') {
  const month = new Date().toISOString().slice(0, 7);
  return useQuery(
    adminQueryOptions('r2-usage', { range, month }, (signal) => fetchR2Usage(range, signal)),
  );
}

function display(value: number | null) {
  return value === null ? '暂无数据' : formatNumber(value);
}

function utc(value: string) {
  return new Date(value).toISOString().slice(0, 19).replace('T', ' ');
}

function size(bytes: number) {
  if (bytes === 0) return '0 B';
  if (bytes < 1_000_000) return `${formatNumber(bytes)} B`;
  return `${(bytes / 1_000_000_000).toFixed(3)} GB`;
}

/** Never apply an allowance to an incomplete window or to non-monthly traffic. */
export function R2Summary({ data, detail = false }: { data: R2Usage; detail?: boolean }) {
  const monthly = data.range === 'month';
  const eligible = monthly && data.covered && !data.totals.unknown;
  return (
    <>
      {quotas.map(({ key, label, limit, cents }) => {
        const used = data.totals[key];
        const excess = used === null ? null : Math.max(0, used - limit);
        return (
          <div key={key}>
            {eligible && used !== null && excess !== null ? (
              <>
                <Meter label={label} value={used} limit={limit} />
                {detail && (
                  <p className="admin-muted">
                    剩余 {formatNumber(Math.max(0, limit - used))} 次 · 超出 {formatNumber(excess)}{' '}
                    次 · 估算 ${((Math.ceil(excess / 1_000_000) * cents) / 100).toFixed(2)}
                  </p>
                )}
              </>
            ) : (
              <p>
                {label} · {display(used)}
                {monthly && ` · 每月免费 ${formatNumber(limit)} 次`}
              </p>
            )}
          </div>
        );
      })}
      {(!data.covered ||
        data.totals.unknown > 0 ||
        data.totals.a === null ||
        data.totals.b === null) && (
        <p className="admin-error">
          数据不完整，缺失或受影响的类别不估算余额和费用。
          {!data.covered && '保留期未覆盖所选范围。'}
        </p>
      )}
      {data.storage.length ? (
        <p>
          近期存储样本合计 ·{' '}
          {size(data.storage.reduce((sum, row) => sum + row.payloadSize + row.metadataSize, 0))}
        </p>
      ) : (
        <p>近一小时无存储样本</p>
      )}
    </>
  );
}

function Buckets({ data }: { data: R2Usage }) {
  const operations = new Map(data.buckets.map((row) => [row.name, row]));
  const names = new Set([...operations.keys(), ...data.storage.map((row) => row.bucketName)]);
  return (
    <>
      {names.size === 0 && (
        <p className="admin-muted admin-span-12">未返回桶明细，不能推断账号为空。</p>
      )}
      {Array.from(names)
        .sort()
        .map((name) => {
          const counts = operations.get(name);
          const storage = data.storage.filter((row) => row.bucketName === name);
          return (
            <Panel
              className="admin-span-6"
              key={name}
              title={roles.get(name) ?? (name ? '其他桶' : '未归属桶的操作')}
              description={name}
            >
              {counts ? (
                <>
                  <div className="admin-stats-grid">
                    <StatTile label="Class A" value={display(counts.a)} compact={false} />
                    <StatTile label="Class B" value={display(counts.b)} compact={false} />
                  </div>
                  <p className="admin-muted">
                    免费或失败 {formatNumber(counts.excluded)} · 未分类或非标准{' '}
                    {formatNumber(counts.unknown)}
                  </p>
                </>
              ) : (
                <p className="admin-muted">所选范围无操作样本</p>
              )}
              {storage.map((row) => (
                <p key={row.storageClass}>
                  {row.storageClass || '未知类型'} · {size(row.payloadSize + row.metadataSize)} ·{' '}
                  {formatNumber(row.objectCount)} 个对象
                  <br />
                  {utc(row.datetime)} UTC
                </p>
              ))}
              {!storage.length && name && <p className="admin-muted">近一小时无存储样本</p>}
            </Panel>
          );
        })}
    </>
  );
}

/** Read-only R2 ledger. Refresh is owned by the workspace header. */
export function R2UsagePage() {
  const [params, setParams] = useSearchParams();
  const range = params.get('range') ?? 'month';
  const query = useR2Usage(range);
  return (
    <>
      <PageHeading
        title="R2 用量"
        description="全账号 · Standard 成功操作估算 · 分析可能采样或延迟，并非账单。"
        query={query}
        controls={
          <SegmentedChoice
            label="操作时间范围"
            value={range}
            options={ranges}
            onValueChange={(value) => setParams({ range: value }, { replace: true })}
          />
        }
      />
      <div className="admin-content admin-grid">
        {query.error && (
          <p className="admin-error admin-span-12">
            请检查时间范围、账号分析读取权限、保留期和查询上限。刷新失败时保留上次结果。
          </p>
        )}
        <AsyncBoundary query={query}>
          {(data) => (
            <>
              <Panel
                title={range === 'month' ? '本月操作与免费额度' : '区间操作 · 不折算月额度'}
                className="admin-span-7"
                description={`${utc(data.from)} 至 ${utc(data.to)} UTC`}
              >
                <R2Summary data={data} detail />
              </Panel>
              <Panel
                title="统计口径"
                className="admin-span-5"
                description={`操作保留期 ${data.retentionSeconds / 86400} 天 · 单次最多 31 天`}
              >
                <p>
                  UTC 自然月参考。A 类写入、列举等每百万 $4.50，B 类读取等每百万
                  $0.36，超出免费量后分别向上取整。
                </p>
                <p>
                  免费或失败 {formatNumber(data.totals.excluded)} 次 · 未分类或非标准{' '}
                  {formatNumber(data.totals.unknown)} 次。未计低频存储、检索和其他费用。
                </p>
                <p>
                  近一小时各桶各类型最新样本含元数据，不是月用量。Standard 每月免费 10
                  GB-month，按计费期每日峰值平均，不能从快照推算余量。
                </p>
              </Panel>
              <Buckets data={data} />
            </>
          )}
        </AsyncBoundary>
      </div>
    </>
  );
}
