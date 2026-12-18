/**
 * ReadyCountdownStatus: the line above a 「完成编辑 / 继续编辑」 key. A seat still editing sees
 * nothing, a done seat its waiting line, and once every seat is done (the countdown armed) every
 * seat sees the shared 「已全部完成，N 秒后交稿」 sentence; at zero the waiting line returns.
 */
import { act, render, screen } from '@testing-library/react';

import { TESTIDS } from '@/testids';

import { ReadyCountdownStatus } from '../ReadyCountdownStatus';

const WAITING_TEST_ID = 'ready-waiting';
const NOW = 100_000;

function renderStatus(isReady: boolean, deadlineAt: number | null) {
  return render(
    <ReadyCountdownStatus
      isReady={isReady}
      deadlineAt={deadlineAt}
      waitingTitle="已提交，等待其他玩家"
      waitingTestId={WAITING_TEST_ID}
    />,
  );
}

describe('ReadyCountdownStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows nothing to a seat still editing while the countdown is unarmed', () => {
    const { container } = renderStatus(false, null);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the waiting line to a done seat while others are still editing', () => {
    renderStatus(true, null);
    expect(screen.getByTestId(WAITING_TEST_ID)).toHaveTextContent('已提交，等待其他玩家');
    expect(screen.queryByTestId(TESTIDS.roomReadySettleCountdown)).toBeNull();
  });

  it('shows the shared countdown sentence once every seat is done', () => {
    renderStatus(true, NOW + 3_000);
    expect(screen.getByTestId(TESTIDS.roomReadySettleCountdown).textContent).toBe(
      '已全部完成，3 秒后交稿',
    );
    expect(screen.queryByTestId(WAITING_TEST_ID)).toBeNull();
  });

  it('returns to the waiting line when the countdown reaches zero', () => {
    renderStatus(true, NOW + 2_000);
    expect(screen.getByTestId(TESTIDS.roomReadySettleCountdown).textContent).toBe(
      '已全部完成，2 秒后交稿',
    );
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(screen.queryByTestId(TESTIDS.roomReadySettleCountdown)).toBeNull();
    expect(screen.getByTestId(WAITING_TEST_ID)).toHaveTextContent('已提交，等待其他玩家');
  });
});
