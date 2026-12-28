import './RoomVoteResult.css';

import ballot from '@/assets/journal/ballot.webp';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { PlacedHeading } from '@/components/SectionHeading';

const marks = {
  approve: { icon: 'check', label: '赞成' },
  reject: { icon: 'close', label: '反对' },
  abstain: { icon: 'minus', label: '弃权' },
} as const;

interface PublicBallot {
  readonly seat: number;
  readonly choice: keyof typeof marks;
  readonly testId: string;
}

/** The projection owns both the totals and whether individual choices are public. */
export function RoomVoteResult({
  summaryTestId,
  title,
  approve,
  reject,
  abstain,
  ballots,
}: {
  readonly summaryTestId: string;
  readonly title?: { readonly text: string; readonly approved: boolean };
  readonly approve: number;
  readonly reject: number;
  readonly abstain?: number;
  readonly ballots: readonly PublicBallot[] | null;
}) {
  const counts = { approve, reject, abstain };
  const choices = ['approve', 'reject', 'abstain'] as const;
  return (
    <>
      <div data-testid={summaryTestId}>
        {title && (
          <p className="room-vote-title" data-approved={title.approved}>
            {title.text}
          </p>
        )}
        <div className="room-vote-totals">
          {choices.map(
            (choice) =>
              counts[choice] !== undefined && (
                <span key={choice} data-choice={choice}>
                  <InkIcon name={marks[choice].icon} />
                  {marks[choice].label} {counts[choice]}
                </span>
              ),
          )}
        </div>
      </div>
      {ballots !== null && (
        <section className="room-vote-details">
          <PlacedHeading className="room-vote-caption">
            <InkWash src={ballot} />
            投票明细
          </PlacedHeading>
          <ul role="list" className="room-vote-list" data-count={ballots.length}>
            {ballots.map(({ seat, choice, testId }) => (
              <li key={seat} data-testid={testId} data-choice={choice}>
                <span className="room-vote-seat">{seat + 1}</span>
                <span className="visually-hidden">号 {marks[choice].label}</span>
                <InkIcon name={marks[choice].icon} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
