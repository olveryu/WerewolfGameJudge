/** 组队选人弹窗：名单多选、满员确认、最终 modal 预选预勾与预选标记、提交中禁用。 */

import type { AvalonViewModel } from '@game-judge/game-engine/games/avalon/public';
import { fireEvent, render } from '@testing-library/react';

import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import { AVALON_ACTION_KEYS } from '../../avalonActionKeys';
import { type AvalonTeamPickKind, AvalonTeamPickModal } from '../AvalonTeamPickModal';

function nominateViewModel(overrides: Partial<AvalonViewModel> = {}): AvalonViewModel {
  return {
    phase: 'nominate',
    mySeat: 4,
    myRole: 'loyalServant',
    seats: [0, 1, 2, 3, 4].map((seat) => ({
      seat,
      displayName: `玩家${seat + 1}`,
      isBot: false,
      isLeader: seat === 4,
      role: null,
    })),
    leaderSeat: 4,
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
    proposedSeats: null,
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
  kind: AvalonTeamPickKind,
  overrides: Partial<AvalonViewModel> = {},
  flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT,
) {
  const onConfirm = vi.fn((_seats: readonly number[]) => Promise.resolve());
  const onClose = vi.fn();
  const utils = render(
    <AvalonTeamPickModal
      seatSource={seatSource(
        [0, 1, 2, 3, 4].map((seat) => seatViewModel(seat, { isSelf: seat === 4 })),
      )}
      open
      viewModel={nominateViewModel(overrides)}
      kind={kind}
      confirmKey={(pickKind, seats) =>
        commandSubmitKey(AVALON_ACTION_KEYS.teamPick(pickKind), '确认', () => onConfirm(seats))
      }
      onClose={onClose}
    />,
    { wrapper: keyGroupWrapper(flight) },
  );
  return { ...utils, onConfirm, onClose };
}

function countText(node: HTMLElement): string | null {
  return node.textContent;
}

describe('AvalonTeamPickModal', () => {
  it('preselect modal starts empty and confirms only at full size', () => {
    const { getByTestId, onConfirm } = renderModal('preselect');
    expect(countText(getByTestId('avalon-team-pick-count'))).toBe('已选 0/2');
    expect(getByTestId('avalon-team-pick-modal')).toBeTruthy();
    const leader = getByTestId('avalon-team-pick-row-4');
    expect(leader).toHaveAccessibleName('5号 玩家5 你 队长');
    expect(leader).not.toBeChecked();
    fireEvent.click(leader);
    expect(leader).toBeChecked();
    fireEvent.click(leader);
    fireEvent.click(getByTestId('avalon-team-pick-confirm'));
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(getByTestId('avalon-team-pick-row-0'));
    expect(countText(getByTestId('avalon-team-pick-count'))).toBe('已选 1/2');
    fireEvent.click(getByTestId('avalon-team-pick-confirm'));
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(getByTestId('avalon-team-pick-row-1'));
    expect(countText(getByTestId('avalon-team-pick-count'))).toBe('已选 2/2');
    fireEvent.click(getByTestId('avalon-team-pick-confirm'));
    expect(onConfirm).toHaveBeenCalledWith([0, 1]);
  });

  it('shows a hint and keeps the selection when tapping past full size', () => {
    const { getByTestId, getByText, onConfirm } = renderModal('preselect');
    fireEvent.click(getByTestId('avalon-team-pick-row-0'));
    fireEvent.click(getByTestId('avalon-team-pick-row-1'));
    fireEvent.click(getByTestId('avalon-team-pick-row-2'));
    expect(getByText('已满员，取消已选座位后再选。')).toBeTruthy();
    expect(countText(getByTestId('avalon-team-pick-count'))).toBe('已选 2/2');
    fireEvent.click(getByTestId('avalon-team-pick-confirm'));
    expect(onConfirm).toHaveBeenCalledWith([0, 1]);
  });

  it('final modal opens pre-checked with the preselect and tags it', () => {
    const { getByTestId, getAllByText, onConfirm } = renderModal('final', {
      preselectedSeats: [0, 1],
    });
    expect(countText(getByTestId('avalon-team-pick-count'))).toBe('已选 2/2');
    expect(getAllByText('预选')).toHaveLength(2);
    fireEvent.click(getByTestId('avalon-team-pick-confirm'));
    expect(onConfirm).toHaveBeenCalledWith([0, 1]);
    // Unchecking one preselected seat drops below full size: confirm locks again.
    fireEvent.click(getByTestId('avalon-team-pick-row-1'));
    expect(countText(getByTestId('avalon-team-pick-count'))).toBe('已选 1/2');
    fireEvent.click(getByTestId('avalon-team-pick-confirm'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cancel closes without confirming; another room command in flight freezes the rows', () => {
    const { getByTestId, onConfirm, onClose, unmount } = renderModal('preselect');
    fireEvent.click(getByTestId('avalon-team-pick-cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    // The sheet portals into document.body, so the first mount must go before the second.
    unmount();
    const submitting = renderModal(
      'preselect',
      {},
      { inFlight: true, pendingKey: 'other-command' },
    );
    expect(submitting.getByTestId('avalon-team-pick-row-0')).toBeDisabled();
    expect(submitting.getByTestId('avalon-team-pick-confirm')).toBeDisabled();
  });

  it('draws its own confirm busy while its command runs, still focusable', () => {
    // A full team, so only the flight decides the confirm's look.
    const { getByTestId } = renderModal(
      'final',
      { preselectedSeats: [0, 1] },
      { inFlight: true, pendingKey: AVALON_ACTION_KEYS.teamPick('final') },
    );
    const confirm = getByTestId('avalon-team-pick-confirm');
    expect(confirm).not.toBeDisabled();
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    expect(confirm).toHaveAttribute('aria-disabled', 'true');
  });
});
