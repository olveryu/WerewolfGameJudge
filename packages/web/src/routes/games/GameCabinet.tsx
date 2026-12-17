import './GameCabinet.css';

import type { ReactNode } from 'react';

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

/** One shelf: a bay of `columns` equal columns, its boxes standing on the board under it. */
export function GameShelf({
  columns,
  children,
}: {
  readonly columns: number;
  readonly children: ReactNode;
}) {
  return (
    <div className="game-cabinet-shelf">
      <div className="game-cabinet-row" style={{ '--game-cabinet-columns': columns }}>
        {children}
      </div>
    </div>
  );
}
