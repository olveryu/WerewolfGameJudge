import './RoomTallyBar.css';

/** Decorative share of a closed tally; the caller provides the visible count. */
export function RoomTallyBar({ count, total }: { readonly count: number; readonly total: number }) {
  return (
    <span className="room-tally-bar" aria-hidden>
      {count > 0 && <span className="room-tally-fill" style={{ '--fill-ratio': count / total }} />}
    </span>
  );
}
