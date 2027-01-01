import './Primitives.css';

/** Small semantic building blocks for the admin workspace. */
import type { UseQueryResult } from '@tanstack/react-query';
import { Fragment, type ReactNode, useEffect, useId, useState } from 'react';

import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { keyLookOf } from '@/components/keyPress';
import { Pressable } from '@/components/Pressable';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { ACKNOWLEDGE_KEYS, showAlert } from '@/utils/alert';
import { handleError } from '@/utils/errorPipeline';
import { log } from '@/utils/logger';

import { usePageSwitcher } from '../AdminShell';

export const formatNumber = (value: number) => value.toLocaleString('zh-CN');

/** Use the site's Chinese units for large counts while keeping small values exact. */
export function formatCompactNumber(value: number): string {
  const magnitude = Math.abs(value);
  for (const [threshold, unit] of [
    [1e12, '万亿'],
    [1e8, '亿'],
    [1e4, '万'],
  ] as const) {
    if (magnitude >= threshold) {
      return `${(value / threshold).toLocaleString('zh-CN', { maximumFractionDigits: 1 })}${unit}`;
    }
  }
  return formatNumber(value);
}

const adminLog = log.extend('AdminRead');
type ReadStatus = Pick<UseQueryResult, 'dataUpdatedAt' | 'isFetching'>;

/** Page-local context below the shared header and navigation. */
export function PageHeading({
  title,
  description,
  query,
  controls,
  action,
}: {
  title: string;
  description: string;
  query?: ReadStatus;
  controls?: ReactNode;
  action?: ReactNode;
}) {
  const switcher = usePageSwitcher();
  return (
    <div className="admin-page-top">
      <div className="admin-page-title-row">
        {switcher === null ? (
          <PlacedHeading className="admin-page-title">{title}</PlacedHeading>
        ) : (
          <PlacedHeading className="admin-page-title">
            <Pressable
              aria-label={`切换页面，当前：${title}`}
              aria-haspopup="dialog"
              aria-expanded={switcher.isOpen}
              onClick={switcher.open}
            >
              <span>{title}</span>
              <InkIcon name="down" className="admin-page-title-chevron" />
            </Pressable>
          </PlacedHeading>
        )}
        {action}
      </div>
      <div className="admin-page-meta">
        <p>{description}</p>
        {query !== undefined && (
          <span className="admin-updated">
            {query.isFetching
              ? '正在更新…'
              : query.dataUpdatedAt === 0
                ? '尚未更新'
                : `更新于 ${new Date(query.dataUpdatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`}
          </span>
        )}
      </div>
      {controls !== undefined && <div className="admin-page-tools">{controls}</div>}
    </div>
  );
}

/** Fine-bordered data panel; spans are layout classes, not hardcoded inline styles. */
export function Panel({
  title,
  description,
  action,
  className = '',
  flush = false,
  children,
  footer,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  flush?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className={`paperboard-panel admin-panel ${className}`}>
      {title !== undefined && (
        <header className="admin-panel-heading">
          <div>
            <PlacedHeading className="admin-panel-title">
              <span className="ink-focus">{title}</span>
            </PlacedHeading>
            {description !== undefined && <p>{description}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={`admin-panel-body${flush ? ' admin-panel-body-flush' : ''}`}>
        {title === undefined ? children : <NestedHeadings>{children}</NestedHeadings>}
      </div>
      {footer}
    </section>
  );
}

function compactMetric(value: string | number): string {
  if (typeof value === 'number') return formatCompactNumber(value);
  return value.replace(/[\d,]+(?:\.\d+)?/g, (measurement) => {
    const number = Number(measurement.replaceAll(',', ''));
    return number >= 10000 ? formatCompactNumber(number) : measurement;
  });
}

/** Compact large measurements without losing access to the exact, unit-bearing value. */
export function StatTile({
  label,
  value,
  hint,
  tone,
  partial = false,
  compact = true,
}: {
  label: string;
  value: string | number;
  hint?: string;
  /** Circle a failure or work awaiting an operator's decision. */
  tone?: 'error' | 'pending' | undefined;
  /** The value is a lower bound: more exists than was counted (drawn as a trailing「+」). */
  partial?: boolean;
  /** Keep quota amounts readable without opening the full-value dialog. */
  compact?: boolean;
}) {
  const shown = partial ? `${value}+` : `${value}`;
  return (
    <div className="admin-stat" data-tone={tone}>
      <span>{label}</span>
      <Pressable
        aria-label={`${label}：${shown}，查看完整数值`}
        onClick={() => showAlert(label, shown, ACKNOWLEDGE_KEYS)}
      >
        <strong
          className={tone ? 'admin-stat-value ink-circle' : 'admin-stat-value'}
          data-figure={typeof value === 'number' || undefined}
        >
          {compact ? compactMetric(value) : value}
          {partial && <small className="admin-stat-partial">+</small>}
        </strong>
      </Pressable>
      {hint && <small>{hint}</small>}
    </div>
  );
}

/** Preserve stale data during refresh; errors remain explicit and retryable. */
export function AsyncBoundary<T>({
  query,
  children,
  empty = false,
}: {
  query: Pick<UseQueryResult<T>, 'data' | 'error' | 'isPending' | 'isFetching' | 'refetch'>;
  children: (data: T) => ReactNode;
  empty?: boolean;
}) {
  // A refetch started elsewhere (the header's refresh) holds the retry key too.
  const keys = useKeyGroup('后台数据', { heldBy: query.isFetching });
  useEffect(() => {
    if (query.error !== null)
      handleError(query.error, { label: '读取后台数据', logger: adminLog, feedback: false });
  }, [query.error]);
  return (
    <>
      {query.error !== null && (
        <div role="alert" className="admin-error-box">
          <div>
            <strong>数据加载失败</strong>
            <p>{query.error.message}</p>
          </div>
          <KeyGroupProvider group={keys}>
            <Button
              variant="secondary"
              size="sm"
              submit={{ key: 'retry', label: '重试读取后台数据', action: () => query.refetch() }}
            >
              重试
            </Button>
          </KeyGroupProvider>
        </div>
      )}
      {query.data === undefined ? (
        query.isPending && (
          <div className="admin-skeleton" role="progressbar" aria-label="正在加载数据">
            <span />
            <span />
            <span />
            <span />
          </div>
        )
      ) : empty ? (
        <p className="admin-empty">所选条件下暂无数据</p>
      ) : (
        children(query.data)
      )}
    </>
  );
}

export interface TableColumn<T> {
  key: string;
  /** The heading; a table whose narrow arrangement merges columns may mark part of it narrow-only. */
  label: ReactNode;
  render: (row: T) => ReactNode;
  numeric?: boolean;
  secondary?: boolean;
  /** The current sort of this column; only the sorted column carries it (`aria-sort`). */
  sort?: 'ascending' | 'descending';
  onSort?: () => void;
}

/**
 * Spans a details row's one cell across the columns the table draws now. Columns step aside with
 * `display: none` (`.admin-secondary-column` by the window, a table's own rules by its container
 * query), so a span over every declared column would put their tracks back into the grid, empty,
 * and `table-layout: fixed` would hand them a share of the width. The header row decides: its
 * displayed cells are the drawn columns, and they change only when the width the table is given
 * does. The observer watches that header row, whose box the span written here leaves alone: the
 * table is fixed-layout at full width and its cells carry no inline borders, so its width is the
 * width it is given, and the header cells' content sets its height. (With inline borders under
 * `border-collapse`, WebKit widens the table by a pixel when the details cell's outer border
 * moves, and the row would be notified again.) The scroll box and the table are the wrong targets:
 * their height follows the details row, so a span change notifies them again, and a second
 * notification in one frame is a ResizeObserver loop error. Callback ref; returns its cleanup
 * (React 19 callback refs).
 */
function spanDrawnColumns(cell: HTMLTableCellElement | null): () => void {
  if (cell === null) throw new Error('[FAIL-FAST] details cell ref called without its element');
  const header = cell.closest('table')?.tHead?.rows[0];
  if (header === undefined) {
    throw new Error('[FAIL-FAST] details cell rendered outside a table with a header row');
  }
  const span = () => {
    let drawn = 0;
    for (const column of header.cells) {
      if (getComputedStyle(column).display !== 'none') drawn += column.colSpan;
    }
    cell.colSpan = drawn;
  };
  span();
  const observer = new ResizeObserver(span);
  observer.observe(header);
  return () => observer.disconnect();
}

/** Native table semantics, accessible sortable headings, and compact responsive rows. */
export function DataTable<T>({
  caption,
  columns,
  rows,
  tableClassName,
  rowKey,
  rowId,
  highlightedRow,
  expandedRow,
  onRowClick,
  rowLabel,
  emptyText,
}: {
  caption: string;
  columns: TableColumn<T>[];
  rows: T[];
  tableClassName?: string;
  rowKey: (row: T) => string;
  rowId?: (row: T) => string;
  highlightedRow?: string;
  expandedRow?: (row: T) => ReactNode;
  onRowClick?: (row: T, element: HTMLTableRowElement) => void;
  rowLabel?: (row: T) => string;
  /** The table's one empty state, worded for the page (guidance goes here, not in a second line). */
  emptyText: string;
}) {
  const captionId = useId();
  function activateRow(row: T, element: HTMLTableRowElement) {
    if (onRowClick === undefined) return;
    element.focus({ preventScroll: true });
    onRowClick(row, element);
  }
  return (
    <div
      className="paperboard-panel admin-table-scroll"
      // eslint-disable-next-line no-restricted-syntax -- a focusable scroll container needs a name, and region carries it
      role="region"
      tabIndex={0}
      aria-labelledby={captionId}
    >
      <table className={tableClassName ? `admin-table ${tableClassName}` : 'admin-table'}>
        <caption id={captionId} className="visually-hidden">
          {caption}
        </caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                aria-sort={column.sort}
                className={`${column.numeric ? 'admin-number' : ''} ${column.secondary ? 'admin-secondary-column' : ''} ${column.onSort ? 'admin-sortable-column' : ''}`}
              >
                {column.onSort ? (
                  <Pressable
                    fullWidth
                    align={column.numeric ? 'end' : 'start'}
                    onClick={column.onSort}
                  >
                    {column.label}
                    <span className="admin-sort-indicator" aria-hidden="true">
                      <InkIcon name="up" />
                      <InkIcon name="down" />
                    </span>
                  </Pressable>
                ) : (
                  column.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const details = expandedRow?.(row);
            return (
              <Fragment key={rowKey(row)}>
                <tr
                  id={rowId?.(row)}
                  data-clickable={onRowClick !== undefined || undefined}
                  tabIndex={onRowClick === undefined ? undefined : 0}
                  aria-label={onRowClick === undefined ? undefined : rowLabel?.(row)}
                  data-highlighted={
                    (highlightedRow !== undefined && rowId?.(row) === highlightedRow) || undefined
                  }
                  onClick={(event) => {
                    if (
                      onRowClick !== undefined &&
                      event.target instanceof Element &&
                      !event.target.closest(
                        'button, a, input, select, textarea, label, [role="button"]',
                      )
                    ) {
                      activateRow(row, event.currentTarget);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.target === event.currentTarget &&
                      (event.key === 'Enter' || event.key === ' ')
                    ) {
                      event.preventDefault();
                      activateRow(row, event.currentTarget);
                    }
                  }}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={`${column.numeric ? 'admin-number' : ''} ${column.secondary ? 'admin-secondary-column' : ''}`}
                    >
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
                {details != null && (
                  <tr>
                    <td ref={spanDrawnColumns}>{details}</td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && <p className="admin-empty">{emptyText}</p>}
    </div>
  );
}

type PagerKey = 'previous' | 'next';

/**
 * Controlled paging; cursor stacks and room page counts stay with their respective owner. A page
 * turn is async work owned by the page's query: the owner keeps the previous page on screen
 * (`placeholderData: keepPreviousData`) and passes `paging` while the requested page loads, so the
 * pressed key reads busy and the other is held (keyPress.ts).
 */
export function CursorPager({
  page,
  hasNext,
  onPrevious,
  onNext,
  paging,
  hint,
}: {
  page: number;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  /** The page asked for by the last press is still loading (the query's `isPlaceholderData`). */
  paging: boolean;
  hint?: string;
}) {
  const [pressed, setPressed] = useState<PagerKey | null>(null);
  // The page turn's work is the query's, not a promise: the key routes its own press and reads
  // its look from the one look table.
  const keyOf = (key: PagerKey, turn: () => void) => ({
    look: keyLookOf({ inFlight: paging, pendingKey: pressed }, key),
    onClick: () => {
      setPressed(key);
      turn();
    },
  });
  const previous = keyOf('previous', onPrevious);
  const next = keyOf('next', onNext);
  return (
    <footer className="admin-pagination">
      <span className="admin-muted">{hint}</span>
      <div>
        <Button variant="secondary" size="sm" {...previous} disabled={page === 1}>
          上一页
        </Button>
        <span aria-live="polite">第 {page} 页</span>
        <Button variant="secondary" size="sm" {...next} disabled={!hasNext}>
          下一页
        </Button>
      </div>
    </footer>
  );
}

/** Render a local date while exposing its full timestamp to mouse and assistive users. */
export function DateLabel({ value }: { value: string | null }) {
  const [now] = useState(() => Date.now());
  if (value === null) return <span className="admin-muted">从未</span>;
  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  const elapsed = now - date.getTime();
  const label =
    elapsed >= 0 && elapsed < 86400000
      ? elapsed < 60000
        ? '刚刚'
        : elapsed < 3600000
          ? `${Math.floor(elapsed / 60000)} 分钟前`
          : `${Math.floor(elapsed / 3600000)} 小时前`
      : date.toLocaleDateString('zh-CN');
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString('zh-CN')}>
      {label}
    </time>
  );
}
