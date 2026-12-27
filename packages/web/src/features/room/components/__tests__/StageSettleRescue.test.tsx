/**
 * StageSettleRescue (D3 follow-up): nothing while the countdown runs or
 * without a deadline, only the waiting sentence at zero before the grace
 * elapses, the retry button for the host once overdue, and the
 * waiting-for-host hint (never the button) for non-hosts.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';

import type { SubmitKey } from '@/components/keyPress';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

import { StageSettleRescue } from '../StageSettleRescue';

const RETRY = 'stage-retry';

const retryKeyOf = (action: () => Promise<void>): SubmitKey => ({
  key: RETRY,
  label: '重试',
  action,
});

function renderRescue(overrides: Partial<ComponentProps<typeof StageSettleRescue>> = {}) {
  const onRetry = vi.fn(async () => undefined);
  render(
    <StageSettleRescue
      remainingSeconds={0}
      isOverdue
      isHost
      retryKey={retryKeyOf(onRetry)}
      waitingLabel="等待推进…"
      {...overrides}
    />,
    { wrapper: keyGroupWrapper() },
  );
  return { onRetry };
}

describe('StageSettleRescue', () => {
  it('renders nothing without a deadline or while the countdown runs', () => {
    renderRescue({ remainingSeconds: null, isOverdue: false });
    expect(screen.queryByTestId(TESTIDS.stageSettleRescue)).toBeNull();
    renderRescue({ remainingSeconds: 12, isOverdue: false });
    expect(screen.queryByTestId(TESTIDS.stageSettleRescue)).toBeNull();
  });

  describe.each(['等待推进…', '等待进入下一阶段…'])('with %s', (waitingLabel) => {
    it('keeps only the game sentence during the grace period', () => {
      renderRescue({ waitingLabel, isOverdue: false });
      expect(screen.getByTestId(TESTIDS.stageSettleRescue).textContent).toBe(waitingLabel);
      expect(screen.queryByTestId(TESTIDS.stageSettleRescueRetryButton)).toBeNull();
    });

    it('replaces the sentence and gives the host the retry once overdue', () => {
      const { onRetry } = renderRescue({ waitingLabel });
      expect(screen.getByTestId(TESTIDS.stageSettleRescue).textContent).toBe(
        '尚未进入下一阶段重新推进',
      );
      fireEvent.click(screen.getByRole('button', { name: '重新推进' }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('replaces the sentence with a single non-host instruction once overdue', () => {
      renderRescue({ waitingLabel, isHost: false });
      expect(screen.getByTestId(TESTIDS.stageSettleRescue).textContent).toBe(
        '尚未进入下一阶段，等待房主处理',
      );
      expect(screen.queryByRole('button')).toBeNull();
    });
  });

  it('leaves waiting feedback to the HUD without hiding an overdue retry', () => {
    renderRescue({ waitingLabel: null, isOverdue: false });
    expect(screen.queryByTestId(TESTIDS.stageSettleRescue)).toBeNull();
    const { onRetry } = renderRescue({ waitingLabel: null });
    expect(screen.getByTestId(TESTIDS.stageSettleRescue).textContent).toBe('重新推进');
    expect(screen.getByTestId(TESTIDS.stageSettleRescueRetryButton)).toBeEnabled();
    fireEvent.click(screen.getByTestId(TESTIDS.stageSettleRescueRetryButton));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the retry busy while its command runs and holds it while another one does', () => {
    const onRetry = vi.fn(async () => undefined);
    const rescue = (
      <StageSettleRescue
        remainingSeconds={0}
        isOverdue
        isHost
        retryKey={retryKeyOf(onRetry)}
        waitingLabel="等待推进…"
      />
    );
    const view = render(rescue, {
      wrapper: keyGroupWrapper({ inFlight: true, pendingKey: RETRY }),
    });
    const retry = screen.getByTestId(TESTIDS.stageSettleRescueRetryButton);
    expect(retry).toHaveAttribute('aria-busy', 'true');
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).not.toBeDisabled();
    fireEvent.click(retry);
    expect(onRetry).not.toHaveBeenCalled();
    view.unmount();
    render(rescue, { wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'other' }) });
    expect(screen.getByTestId(TESTIDS.stageSettleRescueRetryButton)).toBeDisabled();
  });

  it('shows non-hosts the waiting-for-host hint and no button once overdue', () => {
    renderRescue({ isHost: false, waitingLabel: null });
    expect(screen.getByTestId(TESTIDS.stageSettleRescue).textContent).toBe('等待房主处理');
    expect(screen.queryByTestId(TESTIDS.stageSettleRescueRetryButton)).toBeNull();
  });
});
