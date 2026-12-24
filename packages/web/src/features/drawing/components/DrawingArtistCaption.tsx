import './DrawingArtistCaption.css';

import type { ReactNode } from 'react';

import { InkIcon } from '@/components/InkIcon';
import { SeatDot } from '@/components/SeatDot';

/**
 * Who drew the picture on screen: a brush, the artist's seat dot and name, the game's suffix
 * (「的画」「在画」, set against the name with no gap), and an optional trailing slot (reaction chips).
 * Long names and the trailing slot wrap above the drawing.
 * Whether the row shows (the artist's own view, a keyboard state) belongs to the caller.
 */
export function DrawingArtistCaption({
  seat,
  displayName,
  suffix,
  trailing,
}: {
  /** 0-based seat, rendered by the seat dot. */
  readonly seat: number;
  readonly displayName: string;
  readonly suffix: string;
  /** Null: no trailing slot. */
  readonly trailing: ReactNode | null;
}) {
  return (
    <div className="drawing-artist-caption">
      <p className="drawing-artist-caption-who">
        <InkIcon name="pen" />
        <SeatDot seat={seat} />
        <span className="drawing-artist-caption-label">
          <span className="drawing-artist-caption-name">{displayName}</span>
          <span className="drawing-artist-caption-suffix">{suffix}</span>
        </span>
      </p>
      {trailing !== null && <div className="drawing-artist-caption-trailing">{trailing}</div>}
    </div>
  );
}
