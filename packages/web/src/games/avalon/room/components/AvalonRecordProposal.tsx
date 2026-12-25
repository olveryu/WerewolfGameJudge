import './AvalonRecord.css';

import type { AvalonProposalRecordView } from '@game-judge/game-engine/games/avalon/public';

import { Avatar } from '@/components/avatar/Avatar';
import { Disclosure } from '@/components/Disclosure';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { JournalDecision } from '@/features/room/components/JournalRows';
import type { RoomRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { ReviewParticipant } from '@/features/room/review/types';

import { avalonVoteApproveImage, avalonVoteRejectImage } from '../../assets/avalonVoteImages';
import { avalonDecision } from '../avalonRecordCopy';

/** Public ballots can fold independently. A secret or automatic vote has nothing to open. */
export function AvalonRecordProposal({
  proposal,
  index,
  testIdPrefix,
  avatarForSeat,
  participant,
}: {
  readonly proposal: AvalonProposalRecordView;
  readonly index: number;
  readonly testIdPrefix: string;
  readonly avatarForSeat: (seat: number) => RoomRankingAvatar;
  readonly participant: (seat: number) => ReviewParticipant;
}) {
  const decision = avalonDecision(proposal, participant);
  const header = (open: boolean) => (
    <span className="avalon-proposal-head">
      <span className="avalon-proposal-label">
        <strong>第 {index + 1} 次提案</strong>
        {proposal.automatic ? (
          '未投票'
        ) : proposal.ballots === null ? (
          '暗投模式不公布逐人票'
        ) : (
          <span>
            公投 · 逐人票型 <InkIcon name={open ? 'up' : 'down'} />
          </span>
        )}
      </span>
      <JournalDecision decision={decision} prefix={testIdPrefix} />
    </span>
  );
  return (
    <article className="avalon-proposal" data-testid={testIdPrefix}>
      {proposal.automatic || proposal.ballots === null ? (
        <div className="avalon-static-proposal">{header(false)}</div>
      ) : (
        <Disclosure
          variant="header"
          defaultOpen={proposal.approved}
          name={null}
          testId={`${testIdPrefix}-toggle`}
          customMarker
          header={header}
        >
          <ul className="avalon-ballots" aria-label="逐人投票">
            {Object.entries(proposal.ballots).map(([seatText, vote]) => {
              const seat = Number(seatText);
              const avatar = avatarForSeat(seat);
              const approve = vote === 'approve';
              return (
                <li
                  key={seat}
                  aria-label={`${seat + 1}号，${approve ? '赞成' : '反对'}`}
                  data-testid={`${testIdPrefix}-ballot-seat-${seat + 1}`}
                >
                  <Avatar userId={avatar.seed} avatarUrl={avatar.url} size={33} />
                  {seat + 1} 号
                  <InkWash
                    src={approve ? avalonVoteApproveImage : avalonVoteRejectImage}
                    className="journal-count-art"
                  />
                </li>
              );
            })}
          </ul>
        </Disclosure>
      )}
    </article>
  );
}
