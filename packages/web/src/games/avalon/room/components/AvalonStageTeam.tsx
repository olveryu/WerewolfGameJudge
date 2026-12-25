import './AvalonStageModal.css';

import type { AvalonViewModel } from '@game-judge/game-engine/games/avalon/public';

import { ActionArt } from '@/components/ActionArt';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

import { formatAvalonSeatName } from '../../model/avalonSeatName';
import { AvalonPlayerFace } from './AvalonPlayerFace';

/** Public team shown above the ballot or the private quest cards. */
export function AvalonStageTeam({
  stage,
  view,
  seatSource,
}: {
  readonly stage: 'vote' | 'quest';
  readonly view: AvalonViewModel;
  readonly seatSource: RoomSeatDataSource;
}) {
  const proposed = stage === 'vote';
  const seats = proposed ? view.proposedSeats : view.teamSeats;
  return (
    <div className="avalon-stage-team">
      <span className="avalon-stage-team-title">
        <ActionArt name={proposed ? 'ballot' : 'shield'} />
        {proposed ? '待表决的队伍' : '本轮队员'}
      </span>
      {seats?.map((seat) => (
        <span
          key={seat}
          className="avalon-stage-team-member"
          data-testid={proposed ? TESTIDS.avalonVoteTeam(seat) : undefined}
        >
          <AvalonPlayerFace source={seatSource} seat={seat} />
          {formatAvalonSeatName(view, seat)}
        </span>
      ))}
    </div>
  );
}
