import './AvalonRecord.css';

import type { AvalonProposalRecordView } from '@game-judge/game-engine/games/avalon/public';

import { Disclosure } from '@/components/Disclosure';
import { InkIcon } from '@/components/InkIcon';
import { JournalDecision } from '@/features/room/components/JournalRows';
import { PublicBallots } from '@/features/room/components/PublicBallots';
import type { RoomRankingAvatar } from '@/features/room/model/rankingAvatar';
import type { ReviewParticipant } from '@/features/room/review/types';

import { avalonDecision, avalonPublicBallots } from '../avalonRecordCopy';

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
  const votes = avalonPublicBallots(proposal, avatarForSeat);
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
      {!votes ? (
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
          <PublicBallots votes={votes} prefix={testIdPrefix} />
        </Disclosure>
      )}
    </article>
  );
}
