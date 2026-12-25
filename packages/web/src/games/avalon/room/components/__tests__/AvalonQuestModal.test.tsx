/** 出牌弹窗：好人只有成功卡、坏人两张卡 + 已出牌提示 + 揭晓倒计时 + 在途互锁。 */

import type { AvalonPlay, AvalonViewModel } from '@game-judge/game-engine/games/avalon/public';
import { fireEvent, render } from '@testing-library/react';

import { IDLE_KEY_GROUP_FLIGHT } from '@/components/keyPress';
import { confirmAction } from '@/features/room/confirm';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { TESTIDS } from '@/testids';

import { AVALON_ACTION_KEYS } from '../../avalonActionKeys';
import { AvalonQuestModal } from '../AvalonQuestModal';

vi.mock('@/features/room/confirm', () => ({ confirmAction: vi.fn() }));

function questViewModel(overrides: Partial<AvalonViewModel> = {}): AvalonViewModel {
  return {
    phase: 'quest',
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
    requiredSize: null,
    preselectedSeats: null,
    proposedSeats: null,
    teamSeats: [0, 1],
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
  const onPlay = vi.fn((_play: AvalonPlay) => Promise.resolve(true));
  const onRetry = vi.fn(() => Promise.resolve(true));
  const onClose = vi.fn();
  const flight =
    pendingActionKey === undefined
      ? IDLE_KEY_GROUP_FLIGHT
      : { inFlight: true, pendingKey: pendingActionKey };
  const utils = render(
    <AvalonQuestModal
      seatSource={seatSource([0, 1, 2].map((seat) => seatViewModel(seat)))}
      viewModel={questViewModel(overrides)}
      deadlineAt={remainingSeconds === null ? null : Date.now() + 1000 * remainingSeconds}
      isHost={isHost}
      playKey={(play) =>
        commandSubmitKey(AVALON_ACTION_KEYS.questPlay(play), '提交', () => onPlay(play))
      }
      retryKey={commandSubmitKey(AVALON_ACTION_KEYS.retrySettle, '重试', onRetry)}
      onClose={onClose}
    />,
    { wrapper: keyGroupWrapper(flight) },
  );
  return { ...utils, onPlay, onRetry, onClose };
}

describe('AvalonQuestModal', () => {
  it('shows the confirmed team rather than the proposed seats', () => {
    const { getByText, queryByText } = renderModal({ teamSeats: [0, 2] });
    expect(getByText('1 号 · 玩家1')).toBeVisible();
    expect(getByText('3 号 · 玩家3')).toBeVisible();
    expect(queryByText('2 号 · 玩家2')).toBeNull();
  });

  it('offers only the success card to good players', () => {
    const { getByTestId, queryByTestId } = renderModal();
    expect(getByTestId('avalon-quest-success')).toBeTruthy();
    expect(queryByTestId('avalon-quest-fail')).toBeNull();
  });

  it('states the special threshold before a fourth-round choice', () => {
    const { getByText } = renderModal({
      playerCount: 7,
      questResults: ['success', 'fail', 'success'],
    });
    expect(getByText('至少 2 张失败牌才失败')).toBeVisible();
  });

  it('renders the quest artwork as decorative images', () => {
    const { getByTestId } = renderModal({ myRole: 'minion' });
    for (const testId of ['avalon-quest-success', 'avalon-quest-fail']) {
      const image = getByTestId(testId).querySelector('img');
      expect(image).not.toBeNull();
      expect(image?.getAttribute('alt')).toBe('');
      expect(image?.getAttribute('src')).toBeTruthy();
    }
  });

  it('uses different artwork for success and fail', () => {
    const { getByTestId } = renderModal({ myRole: 'minion' });
    const successSrc = getByTestId('avalon-quest-success')
      .querySelector('img')
      ?.getAttribute('src');
    const failSrc = getByTestId('avalon-quest-fail').querySelector('img')?.getAttribute('src');
    expect(successSrc).toBeTruthy();
    expect(failSrc).toBeTruthy();
    expect(successSrc).not.toBe(failSrc);
  });

  it('shows the check badge only on the selected play', () => {
    const { getByTestId } = renderModal({ myRole: 'minion', myPlay: 'fail' });
    const failBadge = getByTestId('avalon-quest-fail').querySelector('.choice-check');
    expect(failBadge).not.toBeNull();
    expect(failBadge?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(getByTestId('avalon-quest-success').querySelector('.choice-check')).toBeNull();
  });

  it('offers both cards to evil players and submits only after confirmation', () => {
    const { getByTestId, onPlay } = renderModal({ myRole: 'minion' });
    fireEvent.click(getByTestId('avalon-quest-fail'));
    expect(onPlay).not.toHaveBeenCalled();
    const confirmation = vi.mocked(confirmAction).mock.calls.at(-1)?.[0];
    if (confirmation === undefined) throw new Error('expected play confirmation');
    expect(confirmation.label).toBe('打出失败');
    void confirmation.onConfirm();
    expect(onPlay).toHaveBeenCalledWith('fail');
  });

  it('prevents dismissal before a play but permits it afterward', () => {
    const before = renderModal();
    expect(before.queryByTestId(TESTIDS.avalonQuestClose)).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(before.onClose).not.toHaveBeenCalled();
    before.unmount();
    const after = renderModal({ myPlay: 'success' });
    fireEvent.click(after.getByTestId(TESTIDS.avalonQuestClose));
    expect(after.onClose).toHaveBeenCalledOnce();
  });

  it('shows the reveal countdown once every play is in', () => {
    const { getByRole } = renderModal({}, 3);
    expect(getByRole('timer')).toHaveTextContent('3 秒后揭晓');
  });

  it('closes changes when the deadline is reached', () => {
    const { getByRole, getByTestId } = renderModal({ pendingPlaySeats: [] }, 0);
    expect(getByRole('timer')).toHaveTextContent('揭晓中…');
    expect(getByTestId(TESTIDS.avalonQuestSuccess)).toBeDisabled();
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

  it('shows my current play without revealing anyone else', () => {
    const { getByText } = renderModal({ myPlay: 'success' });
    expect(getByText(/已出牌（成功）/)).toBeTruthy();
  });

  it('says the played card stays secret, not the player', () => {
    const { getByText, queryByText, unmount } = renderModal({ myPlay: 'success' });
    expect(getByText(/出了什么牌不公开/)).toBeTruthy();
    expect(queryByText(/出牌人不公开/)).toBeNull();
    // The dialog portals into document.body, so the first mount must go before the second.
    unmount();
    const { getByText: getByTextBefore } = renderModal();
    expect(getByTextBefore(/出了什么牌不公开/)).toBeTruthy();
  });

  it('shows the pending seats while the quest is open', () => {
    const { getByTestId, queryByTestId } = renderModal({ pendingPlaySeats: [1] });
    expect(getByTestId('avalon-quest-pending-seats-seat-1')).toBeTruthy();
    expect(queryByTestId('avalon-quest-pending-seats-seat-0')).toBeNull();
  });

  it('hides the pending row once every play is in', () => {
    const { queryByTestId } = renderModal({ pendingPlaySeats: [] }, 3);
    expect(queryByTestId('avalon-quest-pending-seats')).toBeNull();
  });

  it('holds both cards while another room command is in flight', () => {
    const { getByTestId } = renderModal({ myRole: 'minion' }, null, null);
    expect(getByTestId('avalon-quest-success')).toBeDisabled();
    expect(getByTestId('avalon-quest-fail')).toBeDisabled();
  });

  it('keeps the played card busy and focusable while its play is in flight', () => {
    vi.mocked(confirmAction).mockClear();
    const { getByTestId } = renderModal(
      { myRole: 'minion' },
      null,
      AVALON_ACTION_KEYS.questPlay('fail'),
    );
    const fail = getByTestId('avalon-quest-fail');
    expect(fail).not.toBeDisabled();
    expect(fail).toHaveAttribute('aria-busy', 'true');
    expect(fail).toHaveAttribute('aria-disabled', 'true');
    expect(getByTestId('avalon-quest-success')).toBeDisabled();
    fireEvent.click(fail);
    expect(confirmAction).not.toHaveBeenCalled();
  });
});
