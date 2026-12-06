import { fireEvent, render } from '@testing-library/react';

import { keyGroupWrapper } from '@/test-utils/keyGroup';

import { AvalonLadyResultModal } from '../AvalonLadyResultModal';

describe('AvalonLadyResultModal', () => {
  it('shows the checked faction and acknowledges it', () => {
    const onClose = vi.fn(async () => undefined);
    const { getByTestId } = render(
      <AvalonLadyResultModal
        result={{ targetName: '3 号 · 玩家3', faction: 'evil' }}
        acknowledgeKey={{ key: 'avalon-lady-ack', label: '知道了', action: onClose }}
      />,
      { wrapper: keyGroupWrapper() },
    );
    expect(getByTestId('avalon-lady-result-text')).toHaveTextContent('3 号 · 玩家3 是坏人。');
    fireEvent.click(getByTestId('avalon-lady-result-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
