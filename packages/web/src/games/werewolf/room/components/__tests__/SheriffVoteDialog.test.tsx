/** Presentational tests for the sheriff ballot (警长投票弹窗). */

import { fireEvent, render, screen } from '@testing-library/react';

import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import { SheriffVoteDialog } from '@/games/werewolf/room/components/SheriffVoteDialog';
import {
  sheriffActionKey,
  type SheriffElectionPanelModel,
} from '@/games/werewolf/room/day/useSheriffElection';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

import { createModel } from './sheriffElectionModel';

function renderBallot(
  model: SheriffElectionPanelModel,
  flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT,
) {
  return render(<SheriffVoteDialog model={model} onClose={vi.fn()} />, {
    wrapper: keyGroupWrapper(flight),
  });
}

describe('SheriffVoteDialog', () => {
  it('keeps progress in the HUD and reports candidate or abstain intent', () => {
    const model = createModel({
      phase: 'firstVote',
      phaseTitle: '首轮投票',
      candidateRecords: {
        registeredSeats: [0, 1],
        withdrawnSeats: [],
        activeCandidateSeats: [0, 1],
      },
      voteProgress: { submittedCount: 1, eligibleCount: 2, pendingSeats: [1] },
      myBallot: { kind: 'candidate', seat: 1 },
      canVote: true,
      candidateOptions: [
        { seat: 0, isSelected: false },
        { seat: 1, isSelected: true },
      ],
    });
    renderBallot(model);

    expect(screen.getByRole('heading', { name: '选择候选人' })).toBeVisible();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByText(/已投|已提交|未投票/)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.sheriffVoteProgress)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.sheriffVoteProgressPendingSeats)).toBeNull();
    const selected = screen.getByTestId(TESTIDS.sheriffCandidateButton(1));
    expect(selected).toBeEnabled();
    expect(selected).toBeChecked();
    expect(selected).not.toHaveAttribute('aria-busy');
    expect(screen.queryByText(/Alice|Bob/)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.sheriffActiveCandidateSeats)).toBeNull();

    fireEvent.click(screen.getByTestId(TESTIDS.sheriffCandidateButton(1)));
    fireEvent.click(screen.getByTestId(TESTIDS.sheriffAbstainButton));
    expect(model.vote).toHaveBeenNthCalledWith(
      1,
      1,
      sheriffActionKey({ kind: 'vote', targetSeat: 1 }),
    );
    expect(model.vote).toHaveBeenNthCalledWith(
      2,
      null,
      sheriffActionKey({ kind: 'vote', targetSeat: null }),
    );
  });

  it.each([
    ['firstVote', '首轮投票'],
    ['runoffVote', '平票投票'],
  ] as const)('replaces the prompt but keeps the ballot editable in %s', (phase, phaseTitle) => {
    const model = createModel(
      {
        phase,
        phaseTitle,
        candidateRecords: {
          registeredSeats: [0, 1],
          withdrawnSeats: [],
          activeCandidateSeats: [0, 1],
        },
        voteProgress: { submittedCount: 2, eligibleCount: 2, pendingSeats: [] },
        myBallot: { kind: 'candidate', seat: 1 },
        canVote: true,
        candidateOptions: [
          { seat: 0, isSelected: false },
          { seat: 1, isSelected: true },
        ],
      },
      Date.now() + 5000,
    );
    renderBallot(model);

    expect(screen.getByRole('timer')).toHaveTextContent('5 秒后揭晓');
    expect(screen.queryByText(/选择候选人|已投|已提交|未投票/)).toBeNull();
    expect(screen.getByTestId(TESTIDS.sheriffCandidateButton(1))).toBeChecked();
    fireEvent.click(screen.getByTestId(TESTIDS.sheriffCandidateButton(0)));
    expect(model.vote).toHaveBeenCalledWith(0, sheriffActionKey({ kind: 'vote', targetSeat: 0 }));
    expect(screen.queryByTestId(TESTIDS.sheriffVoteProgress)).toBeNull();
    expect(screen.queryByText(/秒后自动公布结果|即将自动公布结果/)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.sheriffVoteProgressPendingSeats)).toBeNull();
  });

  it('locks the ballot without restoring the tally once the deadline is reached', () => {
    const model = createModel(
      {
        phase: 'firstVote',
        phaseTitle: '首轮投票',
        candidateRecords: {
          registeredSeats: [0, 1],
          withdrawnSeats: [],
          activeCandidateSeats: [0, 1],
        },
        voteProgress: { submittedCount: 2, eligibleCount: 2, pendingSeats: [] },
        myBallot: { kind: 'candidate', seat: 1 },
        canVote: false,
        candidateOptions: [],
      },
      0,
    );
    renderBallot(model);

    expect(screen.getByRole('timer')).toHaveTextContent('揭晓中…');
    expect(screen.queryByText('选择候选人')).toBeNull();
    expect(screen.getByTestId(TESTIDS.sheriffAbstainButton)).toBeDisabled();
    expect(screen.queryByTestId(TESTIDS.sheriffVoteProgress)).toBeNull();
    expect(screen.queryByText(/秒后自动公布结果|即将自动公布结果/)).toBeNull();
  });

  it('keeps the pending ballot busy and focusable and holds the other ballots', () => {
    const model = createModel({
      phase: 'firstVote',
      canVote: true,
      canAdvance: true,
      advanceLabel: '公布首轮结果',
      // An open vote always has public candidate records (the view
      // model only reports null records during registration); the ballot
      // renders the projection, which fails fast on the inconsistent
      // combination of an open vote with no records.
      candidateRecords: {
        registeredSeats: [0],
        withdrawnSeats: [],
        activeCandidateSeats: [0],
      },
      voteProgress: { submittedCount: 0, eligibleCount: 1, pendingSeats: [0] },
      myBallot: { kind: 'notSubmitted' },
      candidateOptions: [{ seat: 0, isSelected: false }],
    });
    renderBallot(model, {
      inFlight: true,
      pendingKey: sheriffActionKey({ kind: 'vote', targetSeat: 0 }),
    });

    const candidateButton = screen.getByTestId(TESTIDS.sheriffCandidateButton(0));
    const abstainButton = screen.getByTestId(TESTIDS.sheriffAbstainButton);
    expect(candidateButton).not.toBeDisabled();
    expect(candidateButton).not.toBeChecked();
    expect(candidateButton).toHaveAttribute('aria-busy', 'true');
    expect(candidateButton).toHaveAttribute('aria-disabled', 'true');
    expect(abstainButton).toBeDisabled();
    expect(abstainButton).not.toBeChecked();
    expect(abstainButton).not.toHaveAttribute('aria-busy');
    fireEvent.click(candidateButton);
    fireEvent.click(abstainButton);
    expect(model.vote).not.toHaveBeenCalled();
  });
});
