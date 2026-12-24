import './GameCabinet.css';

import type { ReactNode } from 'react';

import type { GameShelfColumns } from '@/features/navigation/model/gamePicker';

/**
 * Game boxes on paper shelves. `fill` shares the entry page's remaining height between rows.
 */
export function GameCabinet({
  fill = false,
  children,
}: {
  readonly fill?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className="game-cabinet" data-fill={fill || undefined}>
      <div className="game-cabinet-body">{children}</div>
    </div>
  );
}

/**
 * One shelf: its items in rows of `columns` equal columns, the last row filling from the left.
 * Every row is a bay standing on its own board, drawn by the row's first slot, so the rows follow
 * the column count the shelf's width allows.
 */
export function GameShelf<TItem>({
  columns,
  items,
  itemKey,
  children,
}: {
  readonly columns: GameShelfColumns;
  readonly items: readonly TItem[];
  readonly itemKey: (item: TItem) => string;
  readonly children: (item: TItem, index: number) => ReactNode;
}) {
  return (
    <div className="game-cabinet-shelf">
      <div className="game-cabinet-row" data-columns={columns}>
        {items.map((item, index) => (
          <div key={itemKey(item)} className="game-cabinet-slot">
            {children(item, index)}
          </div>
        ))}
      </div>
    </div>
  );
}
