/**
 * Read-only sheriff-election presentation, shared by the election panel's record sections.
 *
 * These pieces render projection rows and nothing else: every presentation decision (which rows
 * exist, in which order, who is the winner) is made once in `sheriffElectionPresentation`, and this
 * file only turns a row into its panel vocabulary (trophy, tally bar, SeatDot). It never derives a
 * record, never branches on a phase or a result, and never reads a ballot. Everything interactive
 * (ballot choices, the effective player's own ballot) stays in SheriffVoteDialog.
 */
import './SheriffElection.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import ballot from '@/assets/journal/ballot.webp';
import sheriffBadge from '@/assets/journal/sheriff.svg';
import { ActionArt } from '@/components/ActionArt';
import { InkWash } from '@/components/InkWash';
import { SeatDot } from '@/components/SeatDot';
import { PlacedHeading } from '@/components/SectionHeading';
import { RoomTallyBar } from '@/features/room/components/RoomTallyBar';
import type { SheriffElectionPresentationRow } from '@/games/werewolf/room/day/sheriffElectionPresentation';
import { TESTIDS } from '@/testids';

type SheriffRow<TKind extends SheriffElectionPresentationRow['kind']> = Extract<
  SheriffElectionPresentationRow,
  { readonly kind: TKind }
>;

/** The election outcome, with its badge, interrupted-election claw or ballot box. */
export function SheriffElectionResultBanner({
  row,
  selfDestructed,
}: {
  readonly row: SheriffRow<'result'>;
  readonly selfDestructed: boolean;
}) {
  const isElected = row.resultKind === 'elected';
  return (
    <div
      className="sheriff-result"
      data-elected={isElected}
      data-testid={TESTIDS.sheriffElectionResult}
    >
      {selfDestructed ? (
        <ActionArt name="claw" className="sheriff-result-claw" />
      ) : (
        <InkWash src={isElected ? sheriffBadge : ballot} className="sheriff-result-medal" />
      )}
      <div className="sheriff-result-text">
        <span className="sheriff-result-title">{row.bannerTitle}</span>
        {row.bannerSubtitle !== null && (
          <span className="sheriff-result-subtitle">{row.bannerSubtitle}</span>
        )}
      </div>
    </div>
  );
}

/**
 * Candidate records: the registration row (withdrawn seats marked and noted), the still-standing
 * candidate row (only when the projection emits one), and the speaking order when the projection
 * emits one.
 */
export function SheriffElectionRecords({
  registrationRow,
  candidatesRow,
  speakingRow,
}: {
  readonly registrationRow: SheriffRow<'registration'>;
  readonly candidatesRow: SheriffRow<'candidates'> | null;
  readonly speakingRow: SheriffRow<'speaking'> | null;
}) {
  return (
    <div className="sheriff-records">
      <div className="sheriff-record-row">
        <span className="sheriff-record-label">上警</span>
        <div className="sheriff-record-column">
          <div className="sheriff-seat-dots" data-testid={TESTIDS.sheriffRegisteredSeats}>
            {registrationRow.seats.length === 0 ? (
              <span className="sheriff-record-empty">无</span>
            ) : (
              registrationRow.seats.map(({ seat, isWithdrawn }) => (
                <SeatDot
                  key={seat}
                  seat={seat}
                  withdrawn={isWithdrawn}
                  {...(isWithdrawn ? { stateLabel: '已退水' } : {})}
                  testId={TESTIDS.sheriffRegisteredSeatDot(seat)}
                />
              ))
            )}
          </div>
          {registrationRow.withdrawnNote !== null && (
            <p className="sheriff-withdrawn-note" data-testid={TESTIDS.sheriffWithdrawnSeats}>
              {registrationRow.withdrawnNote}
            </p>
          )}
        </div>
      </div>
      {candidatesRow !== null && (
        <div className="sheriff-record-row">
          <span className="sheriff-record-label">{candidatesRow.label}</span>
          <div className="sheriff-record-column">
            <div className="sheriff-seat-dots" data-testid={TESTIDS.sheriffActiveCandidateSeats}>
              {candidatesRow.seats.map((seat) => (
                <SeatDot
                  key={seat}
                  seat={seat}
                  testId={TESTIDS.sheriffActiveCandidateSeatDot(seat)}
                />
              ))}
            </div>
          </div>
        </div>
      )}
      {speakingRow !== null && (
        <div className="sheriff-record-row">
          <span className="sheriff-record-label">发言顺序</span>
          <span className="sheriff-record-value" data-testid={TESTIDS.sheriffSpeakingInstruction}>
            {speakingRow.text}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * One closed round as a tally card: a bar per candidate with that candidate's voters grouped
 * underneath, and abstentions demoted to one grey line. The winner flag arrives on the row from
 * the projection; this component only paints it.
 */
export function SheriffElectionCompletedRound({ row }: { readonly row: SheriffRow<'round'> }) {
  const totalVotes = row.candidates.reduce((sum, candidate) => sum + candidate.votes, 0);
  return (
    <section className="sheriff-round" data-testid={TESTIDS.sheriffCompletedRound(row.key)}>
      <PlacedHeading className="sheriff-section-title">
        <ActionArt name="ballot" />
        {row.title}
      </PlacedHeading>
      <div className="sheriff-tally-card">
        {row.candidates.map((candidate) => (
          <div
            key={candidate.seat}
            className="sheriff-tally-group"
            data-winner={candidate.isWinner}
            data-testid={TESTIDS.sheriffTallyGroup(row.key, candidate.seat)}
          >
            <div className="sheriff-tally-row">
              <span className="sheriff-tally-name">{formatSeat(candidate.seat)}</span>
              {candidate.isWinner && (
                <InkWash src={sheriffBadge} className="sheriff-tally-trophy" />
              )}
              <RoomTallyBar count={candidate.votes} total={totalVotes} />
              <span className="sheriff-tally-count">{candidate.votes} 票</span>
            </div>
            {candidate.voterSeats.length > 0 && (
              <div
                className="sheriff-voter-chips"
                role="group"
                aria-label={`${formatSeat(candidate.seat)}的投票人`}
              >
                {candidate.voterSeats.map((voterSeat) => (
                  <span
                    key={voterSeat}
                    className="sheriff-voter-chip"
                    data-testid={TESTIDS.sheriffBallotChip(row.key, voterSeat)}
                  >
                    <SeatDot seat={voterSeat} size="sm" />
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
        {row.abstainingSeats.length > 0 && (
          <div className="sheriff-abstain-row" data-testid={TESTIDS.sheriffAbstainRow(row.key)}>
            <span className="sheriff-abstain-label">弃票</span>
            {row.abstainingSeats.map((voterSeat) => (
              <span
                key={voterSeat}
                data-testid={TESTIDS.sheriffAbstainChip(row.key, voterSeat)}
                role="img"
                aria-label={`${voterSeat + 1}号弃票`}
              >
                <SeatDot seat={voterSeat} size="sm" />
              </span>
            ))}
          </div>
        )}
        {row.isEmpty && <span className="sheriff-empty-ballots">无投票人</span>}
      </div>
    </section>
  );
}
