/**
 * StageSettleCountdown: the shared settle countdown sentence shows only while an armed countdown
 * still has seconds left; before arming and at zero (where StageSettleRescue takes over) it
 * renders nothing.
 */
import { render, screen } from '@testing-library/react';

import { StageSettleCountdown } from '../StageSettleCountdown';

const TEST_ID = 'settle-countdown';

describe('StageSettleCountdown', () => {
  it('shows the shared sentence while seconds remain', () => {
    render(<StageSettleCountdown remainingSeconds={3} kind="投票" testId={TEST_ID} />);
    expect(screen.getByTestId(TEST_ID).textContent).toBe('已全部投票，3 秒后揭晓');
  });

  it('names the submission kind', () => {
    render(<StageSettleCountdown remainingSeconds={1} kind="出牌" testId={TEST_ID} />);
    expect(screen.getByTestId(TEST_ID).textContent).toBe('已全部出牌，1 秒后揭晓');
  });

  it.each([null, 0])('renders nothing for %s remaining seconds', (remainingSeconds) => {
    const { container } = render(
      <StageSettleCountdown remainingSeconds={remainingSeconds} kind="投票" testId={TEST_ID} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
