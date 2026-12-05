import { fireEvent, render, screen } from '@testing-library/react';

import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { StepCardPicker } from '../StepCardPicker';
import type { StepCardPickerModel } from '../useStepInteraction';

vi.mock('@/utils/alertPresets', () => ({ showNoticeToast: vi.fn() }));

const CARDS = [
  { index: 0, label: '不可用卡牌', unavailableReason: '该卡牌已使用' },
  { index: 1, label: '可用卡牌', unavailableReason: null },
];

function model(overrides: Partial<StepCardPickerModel> = {}): StepCardPickerModel {
  return {
    title: '选择卡牌',
    portrait: { gameType: 'werewolf', roleId: 'thief', url: '/portraits/thief.webp' },
    hint: '选择一张',
    cards: CARDS,
    selectedIndex: null,
    onSelect: vi.fn(),
    onClose: vi.fn(),
    heldBy: false,
    confirm: null,
    ...overrides,
  };
}

describe('StepCardPicker', () => {
  it('selects an available card, reports an unavailable one and cannot confirm without a card', () => {
    const picker = model();
    render(<StepCardPicker model={picker} />);

    expect(screen.getByTestId(TESTIDS.stepCardPicker)).toHaveAccessibleName('选择卡牌');
    expect(screen.getByText('选择一张')).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.stepCardConfirm)).toBeDisabled();

    fireEvent.click(screen.getByTestId(TESTIDS.stepCardOption(0)));
    expect(showNoticeToast).toHaveBeenCalledWith('暂不可选', '该卡牌已使用');
    expect(picker.onSelect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId(TESTIDS.stepCardOption(1)));
    expect(picker.onSelect).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(picker.onClose).toHaveBeenCalledOnce();
  });

  it('confirms the selected card inside the sheet', () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    render(
      <StepCardPicker
        model={model({
          selectedIndex: 1,
          confirm: { label: '确认选择', note: '选定后不可更改', onConfirm },
        })}
      />,
    );

    expect(screen.getByTestId(TESTIDS.stepCardOption(1))).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('选定后不可更改')).toBeInTheDocument();
    const confirm = screen.getByTestId(TESTIDS.stepCardConfirm);
    expect(confirm).toHaveTextContent('确认选择');
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('does not confirm again while its confirmation is in flight', () => {
    const onConfirm = vi.fn(() => new Promise<never>(() => undefined));
    render(
      <StepCardPicker
        model={model({
          selectedIndex: 1,
          confirm: { label: '确认选择', note: '选定后不可更改', onConfirm },
        })}
      />,
    );
    const confirm = screen.getByTestId(TESTIDS.stepCardConfirm);
    fireEvent.click(confirm);
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('holds the confirm key while the room is locked by other work', () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    render(
      <StepCardPicker
        model={model({
          selectedIndex: 1,
          heldBy: true,
          confirm: { label: '确认选择', note: '选定后不可更改', onConfirm },
        })}
      />,
    );
    const confirm = screen.getByTestId(TESTIDS.stepCardConfirm);
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
