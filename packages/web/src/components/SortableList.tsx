import './SortableList.css';

/**
 * A list the user reorders by dragging a row's handle (pointer, touch, or the keyboard: Space
 * picks the row up, arrows move it, Space drops it, Escape cancels). The one adapter for
 * `@dnd-kit` (eslint `PACKAGE_ADAPTERS`). The caller owns the order: a drop reports the full new
 * order of ids once; the rows show what the caller passes in. Screen readers hear the item's
 * name and position (the live region and instructions of dnd-kit's accessibility plugin).
 */
import {
  Accessibility,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/dom';
import { isSortable } from '@dnd-kit/dom/sortable';
import { move } from '@dnd-kit/helpers';
import { DragDropProvider } from '@dnd-kit/react';
import { useSortable } from '@dnd-kit/react/sortable';
import type { ReactNode } from 'react';

import { log } from '@/utils/logger';

const sortableLog = log.extend('SortableList');

export interface SortableRowHandle {
  /**
   * Spread on the row's drag handle (a key or icon button labelled for its row): its ref, and the
   * marker that gives it the list's drag styling (grab cursor; no touch scrolling or text
   * selection on the handle alone, so the row's text stays selectable and the page scrolls).
   */
  readonly handleProps: {
    readonly ref: (element: Element | null) => void;
    readonly 'data-sortable-handle': '';
  };
  readonly isDragging: boolean;
}

const REORDER_INSTRUCTIONS = '按空格键拿起这一项，用上下方向键移动，再按空格键放下；按 Esc 取消。';

/**
 * The order a drop reports: none for a canceled drag, or for a drop that left every row where it
 * was (a pick-up and put-down in place writes nothing).
 */
export function droppedOrder(
  before: readonly string[],
  after: readonly string[],
  canceled: boolean,
): readonly string[] | null {
  if (canceled) return null;
  if (after.every((id, index) => id === before[index])) return null;
  return after;
}

export function SortableList<Item extends { readonly id: string }>({
  label,
  itemLabel,
  items,
  disabled,
  onReorder,
  renderItem,
}: {
  /** Accessible name of the list. */
  readonly label: string;
  /** How screen readers name an item in move announcements. */
  readonly itemLabel: (item: Item) => string;
  readonly items: readonly Item[];
  /** While a save of the last drop runs, rows hold still. */
  readonly disabled: boolean;
  readonly onReorder: (ids: readonly string[]) => void;
  readonly renderItem: (item: Item, handle: SortableRowHandle) => ReactNode;
}) {
  const nameOf = (id: unknown): string => {
    const item = items.find((candidate) => candidate.id === id);
    if (item === undefined) throw new Error(`SortableList ${label}: unknown item ${String(id)}`);
    return itemLabel(item);
  };
  const accessibility = Accessibility.configure({
    screenReaderInstructions: { draggable: REORDER_INSTRUCTIONS },
    announcements: {
      dragstart: ({ operation: { source } }: DragStartEvent) =>
        source === null ? undefined : `已拿起「${nameOf(source.id)}」。`,
      dragover: ({ operation: { source } }: DragOverEvent) =>
        isSortable(source)
          ? `「${nameOf(source.id)}」移到第 ${source.index + 1} 位，共 ${items.length} 项。`
          : undefined,
      dragend: ({ operation: { source }, canceled }: DragEndEvent) => {
        if (!isSortable(source)) return undefined;
        const name = nameOf(source.id);
        return canceled
          ? `已取消移动，「${name}」回到第 ${source.initialIndex + 1} 位。`
          : `「${name}」放在第 ${source.index + 1} 位。`;
      },
    },
  });
  return (
    <DragDropProvider
      plugins={(defaults) => [
        ...defaults.filter(
          (plugin) =>
            plugin !== Accessibility && !('plugin' in plugin && plugin.plugin === Accessibility),
        ),
        accessibility,
      ]}
      onDragEnd={(event) => {
        const before = items.map((item) => item.id);
        const after = droppedOrder(before, move(before, event), event.canceled);
        if (after === null) return;
        sortableLog.debug('Reordered', { label, from: before, to: after });
        onReorder(after);
      }}
    >
      <ol className="sortable-list" aria-label={label}>
        {items.map((item, index) => (
          <SortableRow
            key={item.id}
            id={item.id}
            index={index}
            disabled={disabled}
            render={(handle) => renderItem(item, handle)}
          />
        ))}
      </ol>
    </DragDropProvider>
  );
}

function SortableRow({
  id,
  index,
  disabled,
  render,
}: {
  readonly id: string;
  readonly index: number;
  readonly disabled: boolean;
  readonly render: (handle: SortableRowHandle) => ReactNode;
}) {
  const { ref, handleRef, isDragging } = useSortable({ id, index, disabled });
  return (
    <li ref={ref} className="sortable-list-row" data-dragging={isDragging}>
      {render({ handleProps: { ref: handleRef, 'data-sortable-handle': '' }, isDragging })}
    </li>
  );
}
