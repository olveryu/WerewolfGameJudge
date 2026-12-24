import { fireEvent, render } from '@testing-library/react';

import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import { AvalonLadyResultModal } from '../AvalonLadyResultModal';

describe('AvalonLadyResultModal', () => {
  it('shows the checked faction and acknowledges it', () => {
    const onClose = vi.fn(async () => undefined);
    const { getByTestId } = render(
      <AvalonLadyResultModal
        result={{
          targetSeat: 2,
          seats: seatSource([0, 1, 2].map((index) => seatViewModel(index))),
          faction: 'evil',
        }}
        acknowledgeKey={{ key: 'avalon-lady-ack', label: '知道了', action: onClose }}
      />,
      { wrapper: keyGroupWrapper() },
    );
    expect(getByTestId('avalon-lady-result-text')).toHaveTextContent('3 号 · 玩家3 是坏人。');
    fireEvent.click(getByTestId('avalon-lady-result-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
