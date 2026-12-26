/** Unit tests for the sheriff-election board status copy. */

import { type GameState, GameStatus } from '@game-judge/game-engine/games/werewolf/public';
import { render, screen } from '@testing-library/react';

import {
  buildSheriffElectionBoardStatus,
  getHudSummary,
} from '@/games/werewolf/room/day/sheriffElectionBoardStatus';
import {
  createSheriffElectionViewModel,
  type SheriffElectionViewModel,
} from '@/games/werewolf/room/day/sheriffElectionViewModel';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { BoardStatusPreview } from '@/test-utils/boardStatus';
import { werewolfSeatView } from '@/test-utils/werewolfState';
import { buildWerewolfTestState } from '@/test-utils/werewolfState';
import { TESTIDS } from '@/testids';

const BASE_VIEW: SheriffElectionViewModel = {
  phase: 'firstVote',
  phaseTitle: '首轮投票',
  phaseDescription: '投票',
  candidateRecords: null,
  speakingInstruction: null,
  voteProgress: null,
  myBallot: null,
  candidateOptions: [],
  completedRounds: [],
  finalResult: null,
  canRegister: false,
  canCancelRegistration: false,
  canWithdraw: false,
  canVote: false,
  canAdvance: false,
  advanceLabel: null,
};

function createModel(
  viewOverrides: Partial<SheriffElectionViewModel>,
  deadlineAt: number | null = null,
): SheriffElectionPanelModel {
  return {
    view: { ...BASE_VIEW, ...viewOverrides },
    deadlineAt,
    register: vi.fn(async () => undefined),
    cancelRegistration: vi.fn(async () => undefined),
    withdraw: vi.fn(async () => undefined),
    vote: vi.fn(async () => undefined),
    voteKey: () => ({ key: 'sheriff-vote', label: '投票', action: vi.fn(async () => undefined) }),
    advance: vi.fn(async () => undefined),
    endBySelfDestruct: vi.fn(() => Promise.resolve()),
  };
}

describe('getHudSummary', () => {
  it('uses the shared voting label while votes are pending', () => {
    const model = createModel({
      voteProgress: { submittedCount: 2, eligibleCount: 4, pendingSeats: [1, 3] },
      canVote: true,
      myBallot: { kind: 'notSubmitted' },
    });

    expect(getHudSummary(model)).toBe('投票中');
  });

  it('tailors registration guidance to the viewer', () => {
    const model = createModel({ phase: 'registration', canRegister: true });
    expect(getHudSummary(model, false)).toBe('可在底部报名上警');
    expect(getHudSummary(model, true)).toBe('请结束报名');
    expect(getHudSummary(createModel({ phase: 'registration' }), false)).toBe('等待房主结束报名');
  });
});

describe('sheriff election board status pending row', () => {
  it('keeps the summary read-only when details are elsewhere', () => {
    const model = createModel({
      voteProgress: { submittedCount: 2, eligibleCount: 4, pendingSeats: [1, 3] },
    });
    render(<BoardStatusPreview status={buildSheriffElectionBoardStatus(model, false)} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.sheriffDetailsButton)).not.toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.sheriffElectionHudPhase)).toHaveTextContent('首轮投票');
    expect(screen.getByTestId(TESTIDS.sheriffHudPendingSeats)).toHaveTextContent('未投票：');
    expect(screen.getByLabelText('2号')).toBeVisible();
    expect(screen.getByLabelText('4号')).toBeVisible();
    expect(document.body).toHaveTextContent('已投 2 / 4 票');
  });

  it('shows the voter the countdown only when the ballot is closed', () => {
    const model = createModel(
      {
        canVote: true,
        voteProgress: { submittedCount: 4, eligibleCount: 4, pendingSeats: [] },
      },
      Date.now() + 5000,
    );
    const { rerender } = render(
      <BoardStatusPreview status={buildSheriffElectionBoardStatus(model, false)} />,
    );
    expect(screen.getByRole('timer')).toHaveTextContent('5 秒后揭晓');
    expect(document.body).not.toHaveTextContent('已投 4 / 4 票');
    rerender(
      <BoardStatusPreview status={buildSheriffElectionBoardStatus(model, false, '白天', true)} />,
    );
    expect(screen.queryByRole('timer')).toBeNull();
    expect(document.body).not.toHaveTextContent('已投 4 / 4 票');
  });

  it.each([false, true])(
    'keeps the public countdown for a non-voter even with a stale open flag (%s)',
    (open) => {
      const model = createModel(
        {
          voteProgress: { submittedCount: 4, eligibleCount: 4, pendingSeats: [] },
        },
        Date.now() + 5000,
      );
      render(
        <BoardStatusPreview status={buildSheriffElectionBoardStatus(model, false, '白天', open)} />,
      );

      expect(screen.queryByTestId(TESTIDS.sheriffHudPendingSeats)).toBeNull();
      expect(document.body).not.toHaveTextContent('已投 4 / 4 票');
      expect(screen.getByRole('timer')).toHaveTextContent('5 秒后揭晓');
    },
  );
});

describe('sheriff election board status registration secrecy', () => {
  function registrationState(): GameState {
    const players: GameState['players'] = {};
    for (let seat = 0; seat < 8; seat += 1) players[seat] = { seat, role: 'villager' };
    return buildWerewolfTestState({
      status: GameStatus.Day,
      templateRoles: Array.from({ length: 8 }, () => 'villager' as const),
      players,
      rules: { isSheriffElectionEnabled: true },
      sheriffElection: {
        phase: 'registration',
        decisionSerial: 1,
        registeredSeats: [1, 3, 5],
        withdrawnSeats: [],
        completedRounds: [],
      },
    });
  }

  it.each([
    ['host', true, 0],
    ['registered player', false, 1],
    ['unregistered player', false, 2],
  ])('shows the %s neither the registrant count nor the names', (_label, isHost, seat) => {
    const view = createSheriffElectionViewModel({
      gameState: werewolfSeatView(registrationState(), seat),
      effectiveSeat: seat,
      isHost,
    });
    if (view === null) throw new Error('expected a view model');
    render(
      <BoardStatusPreview
        status={buildSheriffElectionBoardStatus({ ...createModel({}), view }, isHost)}
      />,
    );

    const hud = screen.getByTestId(TESTIDS.sheriffElectionHud);
    expect(screen.getByTestId(TESTIDS.sheriffElectionHudPhase)).toHaveTextContent('报名进行中');
    expect(screen.queryByTestId(TESTIDS.sheriffHudPendingSeats)).toBeNull();
    expect(hud.textContent).not.toMatch(/\d/);
    expect(hud).not.toHaveTextContent('3 位');
  });
});
