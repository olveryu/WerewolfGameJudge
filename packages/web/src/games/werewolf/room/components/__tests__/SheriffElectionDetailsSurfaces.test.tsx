/** Presentational coverage for sheriff-election details. */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import {
  SheriffElectionDialog,
  SheriffElectionResultDialog,
} from '@/games/werewolf/room/components/SheriffElectionDetailsSurfaces';
import { buildSheriffElectionBoardStatus } from '@/games/werewolf/room/day/sheriffElectionBoardStatus';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { BoardStatusPreview } from '@/test-utils/boardStatus';
import { TESTIDS } from '@/testids';

import { createModel } from './sheriffElectionModel';

const model: SheriffElectionPanelModel = {
  view: {
    phase: 'registration',
    phaseTitle: '报名上警',
    phaseDescription:
      '房主请点击“结束报名”按钮（位于“主持管理”中）。想竞选警长的玩家可在手机上报名，系统随后将随机确定发言顺序。',
    candidateRecords: null,
    speakingInstruction: null,
    voteProgress: null,
    myBallot: null,
    candidateOptions: [],
    completedRounds: [],
    finalResult: null,
    canRegister: true,
    canCancelRegistration: false,
    canWithdraw: false,
    canVote: false,
    canAdvance: false,
    advanceLabel: null,
  },
  deadlineAt: null,
  register: vi.fn(async () => undefined),
  cancelRegistration: vi.fn(async () => undefined),
  withdraw: vi.fn(async () => undefined),
  vote: vi.fn(async () => undefined),
  voteKey: () => ({ key: 'sheriff-vote', label: '投票', action: vi.fn(async () => undefined) }),
  advance: vi.fn(async () => undefined),
  endBySelfDestruct: vi.fn(() => Promise.resolve()),
};

describe('sheriff-election details', () => {
  it('announces the next speech only for an intermediate result', () => {
    const phaseDescription = '首轮平票，接下来进行平票发言';
    const tie = createModel({
      phase: 'result',
      phaseDescription,
      candidateRecords: {
        registeredSeats: [1, 2],
        withdrawnSeats: [],
        activeCandidateSeats: [1, 2],
      },
    });
    const { rerender } = render(<SheriffElectionResultDialog model={tie} remainingSeconds={3} />);
    expect(screen.getByText(phaseDescription)).toBeVisible();

    const elected = createModel({
      ...tie.view,
      finalResult: { kind: 'elected', sheriffSeat: 1 },
    });
    rerender(<SheriffElectionResultDialog model={elected} remainingSeconds={3} />);
    expect(screen.queryByText(phaseDescription)).toBeNull();
    expect(screen.getByText('2号 · 当选警长')).toBeVisible();
  });

  it('shows a compact privacy-safe HUD without a details control', () => {
    render(<BoardStatusPreview status={buildSheriffElectionBoardStatus(model, false)} />);

    expect(screen.getByTestId(TESTIDS.sheriffElectionHudPhase)).toHaveTextContent('报名进行中');
    expect(screen.queryByText(/1号|2号/)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.sheriffDetailsButton)).not.toBeInTheDocument();
  });

  it('renders and closes the details dialog', async () => {
    const close = vi.fn();
    render(<SheriffElectionDialog model={model} onClose={close} />);

    expect(screen.getByRole('dialog', { name: '警长竞选详情' })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.sheriffElectionPanel)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(TESTIDS.roomDialogCloseButton));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });
});
