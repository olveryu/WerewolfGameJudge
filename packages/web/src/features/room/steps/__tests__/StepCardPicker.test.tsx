import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { StepCardPicker } from '../StepCardPicker';
import type { StepCardPickerModel } from '../useStepInteraction';

vi.mock('@/utils/alertPresets', () => ({ showNoticeToast: vi.fn() }));

const CARDS = [
  { index: 0, label: '不可用卡牌', unavailableReason: '该卡牌已使用' },
  { index: 1, label: '可用卡牌', unavailableReason: null },
];

const confirmKey = (action: () => Promise<unknown>) => ({
  label: '确认选择',
  note: '选定后不可更改',
  submit: { key: 'thief-card', label: '确认选择', action },
});

/** The room's group above the sheet, as `RoomShell` provides it. */
function Room({ children }: { readonly children: ReactNode }) {
  const commands = useKeyGroup('房间');
  return <KeyGroupProvider group={commands}>{children}</KeyGroupProvider>;
}

function model(overrides: Partial<StepCardPickerModel> = {}): StepCardPickerModel {
  return {
    title: '选择卡牌',
    portrait: { gameType: 'werewolf', roleId: 'thief', url: '/portraits/thief.webp' },
    hint: '选择一张',
    cards: CARDS,
    selectedIndex: null,
    onSelect: vi.fn(),
    onClose: vi.fn(),
    isBlocked: false,
    confirm: null,
    ...overrides,
  };
}

describe('StepCardPicker', () => {
  it('selects an available card, reports an unavailable one and cannot confirm without a card', () => {
    const picker = model();
    render(<StepCardPicker model={picker} />, { wrapper: Room });

    const sheet = screen.getByTestId(TESTIDS.stepCardPicker);
    const title = screen.getByRole('heading', { level: 1, name: '选择卡牌' });
    expect(sheet).toHaveAttribute('aria-labelledby', title.id);
    expect(sheet).not.toHaveAttribute('aria-label');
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
          confirm: confirmKey(onConfirm),
        })}
      />,
      { wrapper: Room },
    );

    expect(screen.getByTestId(TESTIDS.stepCardOption(1))).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('选定后不可更改')).toBeInTheDocument();
    const confirm = screen.getByTestId(TESTIDS.stepCardConfirm);
    expect(confirm).toHaveTextContent('确认选择');
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('does not confirm again while its confirmation is in flight', async () => {
    let settle: () => void = () => undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    render(
      <StepCardPicker
        model={model({
          selectedIndex: 1,
          confirm: confirmKey(onConfirm),
        })}
      />,
      { wrapper: Room },
    );
    const confirm = screen.getByTestId(TESTIDS.stepCardConfirm);
    fireEvent.click(confirm);
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledOnce();
    await act(async () => settle());
  });

  it('holds the confirm key while narration plays or a durable command awaits the server', () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    render(
      <StepCardPicker
        model={model({ selectedIndex: 1, isBlocked: true, confirm: confirmKey(onConfirm) })}
      />,
      { wrapper: Room },
    );
    expect(screen.getByTestId(TESTIDS.stepCardConfirm)).toBeDisabled();
  });

  it('holds the confirm key while another room command runs', () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    render(
      <StepCardPicker
        model={model({
          selectedIndex: 1,
          confirm: confirmKey(onConfirm),
        })}
      />,
      { wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'other-command' }) },
    );
    const confirm = screen.getByTestId(TESTIDS.stepCardConfirm);
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
