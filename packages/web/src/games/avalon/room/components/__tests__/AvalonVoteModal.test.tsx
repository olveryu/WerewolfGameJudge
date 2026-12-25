/** 投票弹窗：队伍名单 + 赞成/反对大卡片 + 已投提示 + 揭晓倒计时 + 在途互锁。 */

import type { AvalonBallot, AvalonViewModel } from '@game-judge/game-engine/games/avalon/public';
import { fireEvent, render } from '@testing-library/react';

import { IDLE_KEY_GROUP_FLIGHT } from '@/components/keyPress';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { TESTIDS } from '@/testids';

import { AVALON_ACTION_KEYS } from '../../avalonActionKeys';
import { AvalonVoteModal } from '../AvalonVoteModal';

function voteViewModel(overrides: Partial<AvalonViewModel> = {}): AvalonViewModel {
  return {
    phase: 'vote',
    mySeat: 0,
    myRole: 'loyalServant',
    seats: [0, 1, 2].map((seat) => ({
      seat,
      displayName: `玩家${seat + 1}`,
      isBot: false,
      isLeader: seat === 0,
      role: null,
    })),
    leaderSeat: 0,
    nightStep: null,
    evilPeers: null,
    merlinSees: null,
    percivalSees: null,
    nightConfirmed: false,
    step: null,
    hasViewedRole: true,
    unviewedRoleSeats: [],
    requiredSize: 2,
    preselectedSeats: null,
    proposedSeats: [0, 1],
    teamSeats: null,
    myBallot: null,
    pendingVoteSeats: null,
    pendingPlaySeats: null,
    ballots: null,
    voteCounts: null,
    myPlay: null,
    questResults: [],
    questHistory: [],
    roundHistory: [],
    lady: null,
    ladyCheckResult: null,
    ladyHistory: [],
    isAssassin: false,
    canEarlyStrike: false,
    accusedSeat: null,
    winner: null,
    endReason: null,
    rejectStreak: 0,
    vetoLimit: 5,
    voteMode: 'public',
    playerCount: 5,
    lastVoteResult: null,
    ...overrides,
  };
}

function renderModal(
  overrides: Partial<AvalonViewModel> = {},
  remainingSeconds: number | null = null,
  /** The `actionKey` of the room command in flight; undefined when none is. */
  pendingActionKey: string | null | undefined = undefined,
  isHost = false,
) {
  const onVote = vi.fn((_vote: AvalonBallot) => Promise.resolve(true));
  const onRetry = vi.fn(() => Promise.resolve(true));
  const onClose = vi.fn();
  const flight =
    pendingActionKey === undefined
      ? IDLE_KEY_GROUP_FLIGHT
      : { inFlight: true, pendingKey: pendingActionKey };
  const utils = render(
    <AvalonVoteModal
      seatSource={seatSource(
        [0, 1, 2].map((seat) =>
          seatViewModel(seat, {
            player: {
              occupant: { kind: 'human', userId: `user-${seat}` },
              avatarUrl: `https://example.test/${seat}.png`,
              displayName: `玩家${seat + 1}`,
              isAnonymous: false,
            },
          }),
        ),
      )}
      viewModel={voteViewModel(overrides)}
      deadlineAt={remainingSeconds === null ? null : Date.now() + 1000 * remainingSeconds}
      isHost={isHost}
      voteKey={(vote) =>
        commandSubmitKey(AVALON_ACTION_KEYS.vote(vote), '提交', () => onVote(vote))
      }
      retryKey={commandSubmitKey(AVALON_ACTION_KEYS.retrySettle, '重试', onRetry)}
      onClose={onClose}
    />,
    { wrapper: keyGroupWrapper(flight) },
  );
  return { ...utils, onVote, onRetry, onClose };
}

describe('AvalonVoteModal', () => {
  it('lists the proposed team and both ballot cards', () => {
    const { getByTestId, getByText } = renderModal();
    expect(getByText('1 号 · 玩家1')).toBeTruthy();
    expect(getByText('2 号 · 玩家2')).toBeTruthy();
    expect(getByTestId(TESTIDS.avalonVoteTeam(1)).querySelector('img')).toHaveAttribute(
      'src',
      'https://example.test/1.png',
    );
    expect(getByTestId('avalon-vote-approve')).toBeTruthy();
    expect(getByTestId('avalon-vote-reject')).toBeTruthy();
  });

  it('renders the ballot artwork as decorative images', () => {
    const { getByTestId } = renderModal();
    for (const testId of ['avalon-vote-approve', 'avalon-vote-reject']) {
      const image = getByTestId(testId).querySelector('img');
      expect(image).not.toBeNull();
      expect(image?.getAttribute('alt')).toBe('');
      expect(image?.getAttribute('src')).toBeTruthy();
    }
  });

  it('uses different artwork for approve and reject', () => {
    const { getByTestId } = renderModal();
    const approveSrc = getByTestId('avalon-vote-approve').querySelector('img')?.getAttribute('src');
    const rejectSrc = getByTestId('avalon-vote-reject').querySelector('img')?.getAttribute('src');
    expect(approveSrc).toBeTruthy();
    expect(rejectSrc).toBeTruthy();
    expect(approveSrc).not.toBe(rejectSrc);
  });

  it('shows the check badge only on the selected ballot', () => {
    const { getByTestId } = renderModal({ myBallot: 'approve' });
    const approveBadge = getByTestId('avalon-vote-approve').querySelector('.choice-check');
    expect(approveBadge).not.toBeNull();
    expect(approveBadge?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(getByTestId('avalon-vote-reject').querySelector('.choice-check')).toBeNull();
  });

  it('reports the chosen ballot', () => {
    const { getByTestId, onVote } = renderModal();
    fireEvent.click(getByTestId('avalon-vote-reject'));
    expect(onVote).toHaveBeenCalledWith('reject');
  });

  it('shows the reveal countdown once every ballot is in', () => {
    const { getByRole } = renderModal({}, 4);
    expect(getByRole('timer')).toHaveTextContent('4 秒后揭晓');
  });

  it('closes changes when the deadline is reached', () => {
    const { getByRole, getByTestId } = renderModal({ pendingVoteSeats: [] }, 0);
    expect(getByRole('timer')).toHaveTextContent('揭晓中…');
    expect(getByTestId(TESTIDS.avalonVoteReject)).toBeDisabled();
  });

  it('shows the pending seats while voting is incomplete', () => {
    const { getByTestId, queryByTestId } = renderModal({ pendingVoteSeats: [1, 3] });
    const pendingRow = getByTestId('avalon-vote-pending-seats');
    expect(pendingRow).toBeTruthy();
    expect(getByTestId('avalon-vote-pending-seats-seat-1')).toBeTruthy();
    expect(getByTestId('avalon-vote-pending-seats-seat-3')).toBeTruthy();
    expect(queryByTestId('avalon-vote-pending-seats-seat-0')).toBeNull();
  });

  it('hides the pending row once every ballot is in', () => {
    const { queryByTestId } = renderModal({ pendingVoteSeats: [] }, 4);
    expect(queryByTestId('avalon-vote-pending-seats')).toBeNull();
  });

  it('shows the settle rescue to the host once overdue', () => {
    const { getByTestId, onRetry } = renderModal({}, -10, undefined, true);
    fireEvent.click(getByTestId(TESTIDS.stageSettleRescueRetryButton));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the waiting hint and no retry button to non-hosts once overdue', () => {
    const { getByTestId, queryByTestId } = renderModal({}, -10);
    expect(getByTestId(TESTIDS.stageSettleRescue)).toHaveTextContent(/等待房主处理/);
    expect(queryByTestId(TESTIDS.stageSettleRescueRetryButton)).toBeNull();
  });

  it('shows my current ballot and allows changing it', () => {
    const { getByText, getByTestId, onVote } = renderModal({ myBallot: 'approve' });
    expect(getByText(/已投票（赞成）/)).toBeTruthy();
    fireEvent.click(getByTestId('avalon-vote-reject'));
    expect(onVote).toHaveBeenCalledWith('reject');
  });

  it('holds both cards while another room command is in flight', () => {
    const { getByTestId } = renderModal({}, null, null);
    expect(getByTestId('avalon-vote-approve')).toBeDisabled();
    expect(getByTestId('avalon-vote-reject')).toBeDisabled();
  });

  it('keeps the pressed card busy and focusable while its vote is in flight', () => {
    const { getByTestId, onVote } = renderModal({}, null, AVALON_ACTION_KEYS.vote('approve'));
    const approve = getByTestId('avalon-vote-approve');
    expect(approve).not.toBeDisabled();
    expect(approve).toHaveAttribute('aria-busy', 'true');
    expect(approve).toHaveAttribute('aria-disabled', 'true');
    expect(getByTestId('avalon-vote-reject')).toBeDisabled();
    fireEvent.click(approve);
    expect(onVote).not.toHaveBeenCalled();
  });
});
