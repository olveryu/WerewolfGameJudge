import { fireEvent, render } from '@testing-library/react';

import { AvalonLadyResultModal } from '../AvalonLadyResultModal';

describe('AvalonLadyResultModal', () => {
  it('shows the checked faction and acknowledges it', () => {
    const onClose = vi.fn();
    const { getByTestId } = render(
      <AvalonLadyResultModal
        result={{ targetName: '3 号 · 玩家3', faction: 'evil' }}
        requireConfirmation
        acknowledgeKey={{ loading: false, disabled: false, onClick: onClose }}
      />,
    );
    expect(getByTestId('avalon-lady-result-text')).toHaveTextContent('3 号 · 玩家3 是坏人。');
    fireEvent.click(getByTestId('avalon-lady-result-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
