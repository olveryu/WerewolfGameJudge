import './JournalRows.css';

import flag from '@/assets/journal/flag.svg';
import { Avatar } from '@/components/avatar/Avatar';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { PlacedHeading } from '@/components/SectionHeading';
import { JournalFlag } from '@/features/room/components/JournalFlag';

import type {
  ReviewDecision,
  ReviewParticipant,
  ReviewTone,
  ReviewTrailItem,
  ReviewTransfer,
  ReviewTransferPlayer,
} from '../review/types';

export function JournalTrail({
  items,
  activeIndex,
  testId,
}: {
  readonly items: readonly ReviewTrailItem[];
  readonly activeIndex?: number;
  readonly testId?: string;
}) {
  return (
    <div className="journal-trail" data-testid={testId}>
      {items.map((item, index) => (
        <span
          key={item.label}
          className="journal-stop"
          data-active={index === activeIndex}
          role="img"
          aria-label={`${item.label}，${item.status}`}
          data-testid={testId && `${testId}-round-${index + 1}`}
        >
          {item.illustration ? (
            <InkWash src={item.illustration} className="journal-card" />
          ) : (
            <span className="journal-blank">{item.marker}</span>
          )}
          {item.label}
        </span>
      ))}
    </div>
  );
}

export function JournalSeat({
  participant,
  testId,
}: {
  readonly participant: ReviewParticipant;
  readonly testId?: string;
}) {
  return (
    <span
      className="journal-seat"
      data-tone={participant.tone}
      role="img"
      aria-label={`${participant.seat + 1}号`}
      data-testid={testId}
    >
      {participant.seat + 1}
    </span>
  );
}

function TransferPlayer({ player }: { readonly player: ReviewTransferPlayer }) {
  return (
    <div className="journal-transfer-player">
      <span className="journal-transfer-face">
        <Avatar userId={player.avatar.seed} avatarUrl={player.avatar.url} size="fill" />
        <JournalSeat participant={{ seat: player.seat, tone: 'neutral' }} />
      </span>
      <strong>{player.name}</strong>
      {player.label}
    </div>
  );
}

/** A single handover, with the disclosure supplied by the owning game. */
export function JournalTransfer({
  transfer,
  tone,
  testId,
}: {
  readonly transfer: ReviewTransfer;
  readonly tone?: ReviewTone;
  readonly testId?: string;
}) {
  const { footer } = transfer;
  return (
    <section className="journal-transfer" data-testid={testId}>
      <div className="journal-transfer-heading">
        <PlacedHeading className="journal-transfer-title">{transfer.heading}</PlacedHeading>
        {transfer.timing}
      </div>
      <div className="journal-transfer-scene" role="group" aria-label={transfer.summary}>
        <TransferPlayer player={transfer.from} />
        <div className="journal-transfer-path">
          <InkWash src={transfer.illustration} className="journal-transfer-art" />
          <InkIcon name="next" className="journal-transfer-arrow" />
          {transfer.action}
        </div>
        <TransferPlayer player={transfer.to} />
      </div>
      <div className="journal-transfer-footer">
        <InkWash src={footer.illustration} className="journal-transfer-mark" />
        {footer.label}
        {footer.result !== null && (
          <strong className="review-toned" data-tone={tone}>
            {footer.result}
          </strong>
        )}
      </div>
    </section>
  );
}

/** The same compact decision appears in the public record and in the exported report. */
export function JournalDecision({
  decision,
  prefix,
}: {
  readonly decision: ReviewDecision;
  readonly prefix?: string;
}) {
  const { author, members, result, counts } = decision;
  return (
    <span className="journal-decision">
      <span className="journal-decision-line">
        <span className="journal-author">
          {author.tone === 'neutral' ? (
            <InkWash src={flag} className="journal-author-flag" />
          ) : (
            <JournalFlag tone={author.tone} />
          )}
          <JournalSeat
            participant={author}
            testId={prefix && `${prefix}-leader-seat-${author.seat + 1}`}
          />
          {decision.label}
        </span>
        <InkIcon name="next" className="journal-arrow" />
        <span className="journal-members" data-testid={prefix && `${prefix}-team`}>
          {members.map((member) => (
            <JournalSeat
              key={member.seat}
              participant={member}
              testId={prefix && `${prefix}-team-seat-${member.seat + 1}`}
            />
          ))}
        </span>
        <span className="journal-verdict" data-tone={result.tone}>
          {result.text}
        </span>
      </span>
      {counts.length > 0 && (
        <span className="journal-counts">
          {counts.map((count) => (
            <span key={count.text}>
              {count.illustration && (
                <InkWash src={count.illustration} className="journal-count-art" />
              )}
              {count.text}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
