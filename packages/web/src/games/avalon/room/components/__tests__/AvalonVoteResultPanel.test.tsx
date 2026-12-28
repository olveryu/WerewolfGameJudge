/** 投票结算面板：公投/暗投结果和全员确认进度。 */

import type {
  AvalonLastVoteResultView,
  AvalonSeatView,
} from '@game-judge/game-engine/games/avalon/public';
import { fireEvent, render } from '@testing-library/react';

import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

import { AvalonVoteResultPanel } from '../AvalonVoteResultPanel';

const SEATS = [
  { seat: 0, displayName: '阿明', isBot: false, isLeader: true, role: null },
  { seat: 1, displayName: '小红', isBot: false, isLeader: false, role: null },
  { seat: 2, displayName: '机器人3号', isBot: true, isLeader: false, role: null },
  { seat: 3, displayName: '阿强', isBot: false, isLeader: false, role: null },
] as AvalonSeatView[];

const REJECTED_RESULT: AvalonLastVoteResultView = {
  approved: false,
  automatic: false,
  rejectStreak: 2,
  ballots: { 0: 'approve', 1: 'reject', 2: 'reject' },
  approveCount: 1,
  rejectCount: 2,
  abstainCount: 1,
};

function renderPanel(
  result: AvalonLastVoteResultView = REJECTED_RESULT,
  seats: readonly AvalonSeatView[] = SEATS,
  rescue = {
    remainingSeconds: 4 as number | null,
    isOverdue: false,
    isHost: false,
    onRetry: vi.fn(),
  },
) {
  const utils = render(
    <AvalonVoteResultPanel
      result={result}
      seats={seats}
      remainingSeconds={rescue.remainingSeconds}
      isOverdue={rescue.isOverdue}
      isHost={rescue.isHost}
      retryKey={{
        key: 'avalon-retry-settle',
        label: '重试',
        action: async () => {
          rescue.onRetry();
        },
      }}
    />,
    { wrapper: keyGroupWrapper() },
  );
  return utils;
}

describe('AvalonVoteResultPanel', () => {
  it('shows the rejection banner with the streak count', () => {
    const { getByTestId } = renderPanel();
    expect(getByTestId('avalon-vote-result-banner')).toHaveTextContent('组队被否决·第 2 次');
  });

  it('shows the banner artwork above the banner text', () => {
    const { getByTestId } = renderPanel();
    const image = getByTestId('avalon-vote-result-banner-image');
    expect(image.tagName).toBe('IMG');
    expect(image.getAttribute('alt')).toBe('');
    expect(image.getAttribute('src')).toBeTruthy();
  });

  it('uses different banner artwork for approval and rejection', () => {
    const approved = renderPanel({ ...REJECTED_RESULT, approved: true, rejectStreak: 0 });
    const approvedSrc = approved.getByTestId('avalon-vote-result-banner-image').getAttribute('src');
    approved.unmount();
    const rejectedSrc = renderPanel()
      .getByTestId('avalon-vote-result-banner-image')
      .getAttribute('src');
    expect(approvedSrc).toBeTruthy();
    expect(rejectedSrc).toBeTruthy();
    expect(approvedSrc).not.toBe(rejectedSrc);
  });

  it('shows the approval banner when the team passed', () => {
    const { getByTestId } = renderPanel({ ...REJECTED_RESULT, approved: true, rejectStreak: 0 });
    expect(getByTestId('avalon-vote-result-banner')).toHaveTextContent('组队通过');
  });

  it('lists every seat with its ballot in public mode, abstainers included', () => {
    const { getByTestId } = renderPanel();
    expect(getByTestId('avalon-vote-result-row-0')).toHaveTextContent(/^1号 赞成$/);
    expect(getByTestId('avalon-vote-result-row-1')).toHaveTextContent(/^2号 反对$/);
    expect(getByTestId('avalon-vote-result-row-2')).toHaveTextContent(/^3号 反对$/);
    expect(getByTestId('avalon-vote-result-row-3')).toHaveTextContent(/^4号 弃权$/);
    expect(getByTestId('avalon-vote-result-summary')).toHaveTextContent('赞成 1反对 2弃权 1');
  });

  it('shows only counts in secret mode (D7)', () => {
    const { getByTestId, queryByTestId } = renderPanel({ ...REJECTED_RESULT, ballots: null });
    expect(getByTestId('avalon-vote-result-counts')).toHaveTextContent('赞成 1反对 2弃权 1');
    expect(queryByTestId('avalon-vote-result-row-0')).toBeNull();
  });

  it('does not imply a ballot was cast on automatic approval', () => {
    const { getByText, queryByRole, queryByText } = renderPanel({
      ...REJECTED_RESULT,
      approved: true,
      automatic: true,
      ballots: null,
      approveCount: 0,
      rejectCount: 0,
      abstainCount: 0,
    });
    expect(getByText('最后一次组队自动通过')).toBeVisible();
    expect(queryByRole('list')).toBeNull();
    expect(queryByText(/赞成/)).toBeNull();
  });

  it('displays the timer without a confirmation or dismiss action', () => {
    const { getByTestId, getByText, queryByRole } = renderPanel();
    expect(getByText('4 秒后继续')).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(getByTestId('avalon-vote-result-panel')).toBeVisible();
    expect(queryByRole('button', { name: '知道了' })).toBeNull();
  });

  it('lets the overdue host retry result settlement', () => {
    const onRetry = vi.fn();
    const { getByTestId } = renderPanel(REJECTED_RESULT, SEATS, {
      remainingSeconds: 0,
      isOverdue: true,
      isHost: true,
      onRetry,
    });
    fireEvent.click(getByTestId(TESTIDS.stageSettleRescueRetryButton));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
