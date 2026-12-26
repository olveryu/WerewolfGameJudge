/**
 * buildAvalonBoardStatus: the status bar keeps its first line and history
 * entry, and shows the pending seats on a second line while a vote or a
 * quest is open — never on the seat board, never in the details only.
 */
import { render, within } from '@testing-library/react';

import { buildAvalonBoardStatus } from '@/games/avalon/room/avalonBoardStatus';
import { BoardStatusPreview } from '@/test-utils/boardStatus';
import { TESTIDS } from '@/testids';

describe('buildAvalonBoardStatus', () => {
  it('shows the pending seats on a second line while voting is open', () => {
    const { getByTestId, getByText } = render(
      <BoardStatusPreview
        status={buildAvalonBoardStatus({
          latestResult: '任务一 · 成功',
          pendingSeats: { seats: [1, 3], kind: 'vote', eligibleCount: 5 },
          compact: { context: '提案投票中', message: null, progress: '已投 3/5', isVoting: true },
        })}
      />,
    );

    expect(getByText('提案投票中')).toBeTruthy();
    expect(getByTestId(TESTIDS.actionMessage)).toHaveTextContent('已投 3/5');
    expect(getByText('任务一 · 成功')).toBeTruthy();
    const pendingRow = getByTestId('avalon-history-summary-pending-seats');
    expect(pendingRow).toBeTruthy();
    expect(pendingRow).toHaveTextContent('未投票');
    expect(within(pendingRow).getByRole('img', { name: '2号' })).toBeVisible();
    expect(within(pendingRow).getByRole('img', { name: '4号' })).toBeVisible();
    expect(getByTestId('avalon-history-summary').tagName).not.toBe('BUTTON');
  });

  it('labels the pending row 未出牌 while the quest is open', () => {
    const { getByTestId } = render(
      <BoardStatusPreview
        status={buildAvalonBoardStatus({
          latestResult: null,
          pendingSeats: { seats: [2], kind: 'play' },
          compact: {
            context: '任务执行中',
            message: null,
            progress: '已出牌 1/2',
            isVoting: false,
          },
        })}
      />,
    );

    expect(getByTestId('avalon-history-summary-pending-seats')).toHaveTextContent('未出牌：3');
  });

  it('renders no second line once every submission is in', () => {
    const { queryByTestId } = render(
      <BoardStatusPreview
        status={buildAvalonBoardStatus({
          latestResult: null,
          pendingSeats: { seats: [], kind: 'vote', eligibleCount: 5 },
          compact: {
            context: '提案投票',
            message: '已全部投票，等待揭晓',
            progress: null,
            isVoting: false,
          },
        })}
      />,
    );

    expect(queryByTestId('avalon-history-summary-pending-seats')).toBeNull();
  });

  it('exposes action instructions and the completed vote message through the action status', () => {
    const { getByTestId, rerender } = render(
      <BoardStatusPreview
        status={buildAvalonBoardStatus({
          latestResult: null,
          compact: {
            context: '任务一 · 组队进行中',
            message: '点「预选队伍」打开选人',
            progress: null,
            isVoting: false,
          },
        })}
      />,
    );
    expect(getByTestId(TESTIDS.actionMessage)).toHaveTextContent('点「预选队伍」打开选人');

    rerender(
      <BoardStatusPreview
        status={buildAvalonBoardStatus({
          latestResult: null,
          compact: {
            context: '任务一 · 提案投票',
            message: '已全部投票，等待揭晓',
            progress: null,
            isVoting: false,
          },
        })}
      />,
    );
    expect(getByTestId(TESTIDS.actionMessage)).toHaveTextContent('已全部投票，等待揭晓');
  });

  it('renders compact progress and the full pending list alongside the tracks and result', () => {
    const { getByText, getByTestId, getByRole } = render(
      <BoardStatusPreview
        status={buildAvalonBoardStatus({
          tracks: [
            {
              key: 'quests',
              layout: 'cells',
              settlement: 'outcome',
              heading: '任务轨道',
              accessibleLabel: '任务轨道',
              cells: [
                {
                  key: '1',
                  state: 'success',
                  value: '2',
                  caption: null,
                  accessibleLabel: '任务1，2人，成功',
                  detail: null,
                },
              ],
            },
          ],
          latestResult: '任务一 · 成功',
          pendingSeats: { seats: [1, 4], kind: 'play' },
          compact: {
            context: '任务二 · 任务执行中',
            message: null,
            progress: '已出牌 1/3',
            isVoting: false,
          },
        })}
      />,
    );
    expect(getByText('任务二 · 任务执行中')).toBeTruthy();
    expect(getByText('已出牌 1/3')).toBeTruthy();
    const pending = getByTestId(TESTIDS.avalonHistorySummaryPendingSeats);
    expect(pending).toHaveTextContent('未出牌');
    expect(within(pending).getByRole('img', { name: '2号' })).toBeVisible();
    expect(within(pending).getByRole('img', { name: '5号' })).toBeVisible();
    expect(getByText('任务轨道')).toBeTruthy();
    expect(getByRole('img', { name: '任务1，2人，成功' })).toHaveAttribute('data-state', 'success');
    expect(getByText('任务一 · 成功')).toBeTruthy();
  });
});
