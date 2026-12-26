import './PendingSeatsRow.css';

import { SeatDot } from '@/components/SeatDot';
import { TESTIDS } from '@/testids';

import type { PendingSubmissions } from '../model/RoomBoardStatus';

/** Public progress is shown only in the board status, independent of its artwork. */
export function PendingSeatsRow(props: PendingSubmissions) {
  const { seats, testId } = props;
  if (!seats.length) return null;
  if (props.kind === 'vote' && props.eligibleCount === seats.length) {
    return (
      <span className="pending-seats-row" data-testid={testId}>
        全员待投
      </span>
    );
  }
  return (
    <span className="pending-seats-row" data-testid={testId}>
      <span
        className="pending-seats-label"
        data-testid={testId === undefined ? undefined : `${testId}-label`}
      >
        {props.kind === 'vote' ? '未投票' : '未出牌'}
        <span className="visually-hidden">：</span>
      </span>
      {seats.map((seat) => (
        <SeatDot
          key={seat}
          seat={seat}
          size="ticket"
          {...(testId === undefined ? {} : { testId: TESTIDS.pendingSeat(testId, seat) })}
        />
      ))}
    </span>
  );
}
