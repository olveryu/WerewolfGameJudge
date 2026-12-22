import './GameCabinet.css';

import type { ReactNode } from 'react';

import type { GameShelfColumns } from '@/features/navigation/model/gamePicker';

/**
 * The game picker's cabinet: a lacquered shelf unit with a crown, side panels, one bay per shelf
 * (its back panel shaded inside) on a board, and a plinth. `fill` stretches it over what the first
 * screen leaves (the entry page), sharing the height between its shelves. Its parts are decoration;
 * the boxes on its shelves are the page's content.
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
      <div className="game-cabinet-crown" aria-hidden="true" />
      <div className="game-cabinet-body">{children}</div>
      <div className="game-cabinet-plinth" aria-hidden="true" />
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

/**
 * Text printed on the board a slot's box stands on (an entry shelf's count). Decoration: the box's
 * key says it in its own name.
 */
export function GameShelfLabel({ children }: { readonly children: ReactNode }) {
  return (
    <span className="game-cabinet-label" aria-hidden="true">
      {children}
    </span>
  );
}
