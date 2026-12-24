import './Charts.css';

/** Dependency-free, accessible admin visualizations. */
import { useId } from 'react';

import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import { Pressable } from '@/components/Pressable';
import { ACKNOWLEDGE_KEYS, showAlert } from '@/utils/alert';

import { formatCompactNumber, formatNumber } from './Primitives';

/** Quota thresholds are shared by the linear and circular views. */
function quotaTone(value: number, limit: number) {
  const ratio = limit === 0 ? 0 : value / limit;
  return ratio >= 0.95 ? 'danger' : ratio >= 0.8 ? 'warning' : 'success';
}

/** The tone is always spelled out (mock: “注意 63%”), never carried by color alone. */
function quotaToneWord(tone: ReturnType<typeof quotaTone>) {
  return tone === 'danger' ? '异常' : tone === 'warning' ? '注意' : '充足';
}

/** Native progress semantics plus an untruncated textual numerator and denominator. */
export function Meter({ label, value, limit }: { label: string; value: number; limit: number }) {
  const tone = quotaTone(value, limit);
  const percent = limit === 0 ? 0 : (value / limit) * 100;
  const percentText = Number(percent.toFixed(1)).toString();
  return (
    <div className="admin-meter" data-tone={tone}>
      <div>
        <span>
          {label}{' '}
          <Badge tone={tone}>
            {quotaToneWord(tone)} {percentText}%
          </Badge>
        </span>
        <Pressable
          align="end"
          aria-label={`${label}：${formatNumber(value)} / ${formatNumber(limit)}，查看完整数值`}
          onClick={() =>
            showAlert(label, `${formatNumber(value)} / ${formatNumber(limit)}`, ACKNOWLEDGE_KEYS)
          }
        >
          <span className="admin-numeric-detail">
            {formatCompactNumber(value)} / {formatCompactNumber(limit)}
          </span>
        </Pressable>
      </div>
      <progress
        className="admin-progress"
        aria-label={label}
        value={value}
        max={Math.max(1, limit)}
      />
    </div>
  );
}

/** Circular account quota; the text remains meaningful if SVG is unavailable. */
export function QuotaRing({ value, limit }: { value: number; limit: number }) {
  const percent = limit === 0 ? 0 : (value / limit) * 100;
  return (
    <div className="admin-quota-ring" data-tone={quotaTone(value, limit)}>
      <svg viewBox="0 0 120 120" aria-hidden>
        <circle className="admin-ring-track" cx="60" cy="60" r="50" />
        <circle
          className="admin-ring-value"
          cx="60"
          cy="60"
          r="50"
          pathLength="100"
          strokeDasharray={`${Math.min(100, percent)} 100`}
          transform="rotate(-90 60 60)"
        />
      </svg>
      <div>
        <strong>{percent.toFixed(1)}%</strong>
        <span>免费日额度</span>
      </div>
    </div>
  );
}

/** Bar lengths encode numeric counts; labels can expose another measurement alongside them. */
export function BarList({
  items,
  unit = '',
}: {
  items: { label: string; value: number; detail?: string }[];
  unit?: string;
}) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return items.length === 0 ? (
    <p className="admin-empty">所选范围暂无记录</p>
  ) : (
    <ul className="admin-bar-list">
      {items.map((item, index) => (
        <li key={`${item.label}:${index}`}>
          <div>
            <span title={item.label}>{item.label}</span>
            <strong title={item.detail ?? `${formatNumber(item.value)}${unit}`}>
              {item.detail ?? `${formatCompactNumber(item.value)}${unit}`}
            </strong>
          </div>
          <progress
            className="admin-progress"
            aria-label={item.label}
            value={item.value}
            max={max}
          />
        </li>
      ))}
    </ul>
  );
}

/** Smoothed area series, with exact count/time values exposed in a native disclosure. */
export function AreaChart({
  points,
  label = '请求趋势',
  unit = '次',
  timeZone,
  onSelectPoint,
}: {
  points: { timestamp: string; count: number }[];
  label?: string;
  unit?: string;
  timeZone?: string;
  onSelectPoint?: (timestamp: string) => void;
}) {
  const id = useId();
  function formatTimestamp(timestamp: string) {
    const formatted = new Date(timestamp).toLocaleString('zh-CN', { timeZone });
    return timeZone === 'UTC' ? `${formatted} UTC` : formatted;
  }
  if (points.length === 0) return <p className="admin-empty">所选范围暂无趋势记录</p>;
  const peak = Math.max(...points.map((point) => point.count));
  const scale = Math.max(1, peak);
  const coordinates = points.map((point, index) => ({
    x: points.length === 1 ? 300 : (index / (points.length - 1)) * 600,
    y: 160 - (point.count / scale) * 145,
  }));
  const peakPoint = coordinates[points.findIndex((point) => point.count === peak)];
  const first = coordinates[0];
  const last = coordinates.at(-1);
  if (first === undefined || last === undefined) throw new Error('Chart points must not be empty');
  let path = `M ${first.x} ${first.y}`;
  for (let index = 1; index < coordinates.length; index += 1) {
    const previous = coordinates[index - 1];
    const current = coordinates[index];
    if (previous === undefined || current === undefined)
      throw new Error('Missing chart coordinate');
    const middle = (previous.x + current.x) / 2;
    path += ` C ${middle} ${previous.y} ${middle} ${current.y} ${current.x} ${current.y}`;
  }
  return (
    <div className="admin-area-chart">
      <p className="admin-chart-peak" aria-hidden="true">
        <span className="ink-focus">
          最高 {formatNumber(peak)} {unit}
        </span>
      </p>
      <svg
        viewBox="-8 0 616 180"
        role="img"
        aria-label={`${label}，共 ${points.length} 个时段，最高 ${formatNumber(peak)} ${unit}`}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-pine)" stopOpacity="0.3" />
            <stop offset="100%" stopColor="var(--color-pine)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[15, 87.5, 160].map((y) => (
          <line key={y} x1="0" y1={y} x2="600" y2={y} className="admin-chart-grid" />
        ))}
        <path d={`${path} L ${last.x} 160 L ${first.x} 160 Z`} fill={`url(#${id})`} />
        <path d={path} fill="none" stroke="var(--color-pine)" strokeWidth="3" />
        {peakPoint !== undefined && (peak > 0 || coordinates.length === 1) && (
          <circle
            cx={peakPoint.x}
            cy={peakPoint.y}
            r="5"
            fill="var(--color-surface)"
            stroke="var(--color-pine)"
            strokeWidth="3"
          />
        )}
      </svg>
      <div className="admin-chart-labels">
        <span>{formatTimestamp(points[0]?.timestamp ?? '')}</span>
        <span>{formatTimestamp(points.at(-1)?.timestamp ?? '')}</span>
      </div>
      <div className="admin-chart-data-fold">
        <Disclosure variant="plain" label="查看趋势数据">
          <ul className="admin-chart-data">
            {points.map((point) => (
              <li key={point.timestamp}>
                {onSelectPoint === undefined ? (
                  <>
                    {formatTimestamp(point.timestamp)} · {formatNumber(point.count)} {unit}
                  </>
                ) : (
                  <Button variant="text" size="sm" onClick={() => onSelectPoint(point.timestamp)}>
                    {formatTimestamp(point.timestamp)} · {formatNumber(point.count)} {unit} ·
                    查看该时段查询
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Disclosure>
      </div>
    </div>
  );
}
