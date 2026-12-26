import './RoomCount.css';

import type { RoomTally } from '../model/RoomBoardStatus';

/** Keep the numbers and their business unit together, including in a live timer. */
export function RoomCount({ current, total, label, unit }: RoomTally) {
  return (
    <span className="room-count">
      {label && `${label} `}
      <strong>{current}</strong>
      {total !== undefined && <span> / {total}</span>} <small>{unit}</small>
    </span>
  );
}
