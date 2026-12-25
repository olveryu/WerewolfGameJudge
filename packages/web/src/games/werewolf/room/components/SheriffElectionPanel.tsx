/**
 * Presentational sheriff-election panel.
 *
 * Renders the state-driven public record, read-only: the ballot lives in `SheriffVoteDialog`.
 * It does not derive eligibility or call services. The record is drawn graphically first: seat
 * dots for candidacy, tally bars with voters grouped under their candidate, and a banner for the
 * outcome.
 */
import './SheriffElection.css';

import {
  createSheriffElectionPresentationFromView,
  type SheriffElectionPresentationRow,
} from '@/games/werewolf/room/day/sheriffElectionPresentation';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { TESTIDS } from '@/testids';

import {
  SheriffElectionCompletedRound,
  SheriffElectionRecords,
  SheriffElectionResultBanner,
} from './SheriffElectionReadOnly';

export function SheriffElectionPanel({ model }: { readonly model: SheriffElectionPanelModel }) {
  const { view } = model;
  // The panel renders the projection, not the view model fields directly: every presentation
  // decision (rows, order, winner) is made once in the projection. It opens on a settled election
  // (the record once completed, the result dialog); the live tally is the ballot dialog's.
  const presentation = createSheriffElectionPresentationFromView(view);
  const resultRow = presentation.rows.find((row) => row.kind === 'result');
  const registrationRow = presentation.rows.find((row) => row.kind === 'registration');
  const candidatesRow = presentation.rows.find((row) => row.kind === 'candidates') ?? null;
  const speakingRow = presentation.rows.find((row) => row.kind === 'speaking') ?? null;
  const roundRows = presentation.rows.filter(
    (row): row is Extract<SheriffElectionPresentationRow, { readonly kind: 'round' }> =>
      row.kind === 'round',
  );

  return (
    <div className="sheriff-panel" data-testid={TESTIDS.sheriffElectionPanel}>
      {resultRow !== undefined && (
        <SheriffElectionResultBanner
          row={resultRow}
          selfDestructed={
            view.finalResult?.kind === 'noSheriff' && view.finalResult.reason === 'selfDestruct'
          }
        />
      )}

      {registrationRow !== undefined && (
        <SheriffElectionRecords
          registrationRow={registrationRow}
          candidatesRow={candidatesRow}
          speakingRow={speakingRow}
        />
      )}

      {roundRows.length > 0 && <hr className="sheriff-divider" />}
      {roundRows.map((row) => (
        <SheriffElectionCompletedRound key={row.key} row={row} />
      ))}
    </div>
  );
}
