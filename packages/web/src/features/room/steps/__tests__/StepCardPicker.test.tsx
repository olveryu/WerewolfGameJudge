import { fireEvent, render, screen } from '@testing-library/react';

import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { StepCardPicker } from '../StepCardPicker';

vi.mock('@/utils/alertPresets', () => ({ showNoticeToast: vi.fn() }));

describe('StepCardPicker', () => {
  it('renders generic cards and reports an unavailable card reason', () => {
    const onPick = vi.fn();
    const onClose = vi.fn();
    render(
      <StepCardPicker
        model={{
          title: '选择卡牌',
          hint: '选择一张',
          cards: [
            { index: 0, label: '不可用卡牌', unavailableReason: '该卡牌已使用' },
            { index: 1, label: '可用卡牌', unavailableReason: null },
          ],
          onPick,
          onClose,
        }}
      />,
    );

    expect(screen.getByTestId(TESTIDS.stepCardPicker)).toHaveAccessibleName('选择卡牌');
    expect(screen.getByText('选择一张')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId(TESTIDS.stepCardOption(0)));
    expect(showNoticeToast).toHaveBeenCalledWith('暂不可选', '该卡牌已使用');
    expect(onPick).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId(TESTIDS.stepCardOption(1)));
    expect(onPick).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
