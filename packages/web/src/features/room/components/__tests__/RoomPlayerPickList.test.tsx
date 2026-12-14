/** Keyboard contract of the shared seat picker: a single pick is a radio group with one Tab stop. */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight, type SubmitKey } from '@/components/keyPress';
import { keyGroupWrapper } from '@/test-utils/keyGroup';

import {
  RoomPlayerPickDialog,
  type RoomPlayerPickMode,
  RoomPlayerPickSheet,
  type RoomPlayerPickTitleIcon,
} from '../RoomPlayerPickList';

const players = [1, 2, 3, 4].map((seat) => ({
  seat,
  label: `${seat}号`,
  tag: null,
  isPreselected: false,
  disabledReason: seat === 3 ? '已离房' : null,
}));

function renderPicker(
  mode: RoomPlayerPickMode,
  initialSelection: readonly number[] = [],
  titleIcon?: RoomPlayerPickTitleIcon,
  shell: {
    readonly kind: 'sheet' | 'dialog';
    readonly closeLabel?: string;
    readonly onClose?: () => void;
  } = { kind: 'sheet' },
  flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT,
) {
  const props = {
    title: '选人',
    titleIcon,
    hint: '选择一名玩家',
    mode,
    initialSelection,
    players,
    confirmLabel: '确认',
    confirmKey: (): SubmitKey => ({ key: 'pick', label: '确认', action: () => Promise.resolve() }),
    onClose: shell.onClose ?? (() => undefined),
    testIds: { modal: 'pick', row: (seat: number) => `pick-${seat}` },
  };
  return render(
    shell.kind === 'sheet' ? (
      <RoomPlayerPickSheet open {...props} />
    ) : (
      <RoomPlayerPickDialog open {...props} closeLabel={shell.closeLabel} />
    ),
    { wrapper: keyGroupWrapper(flight) },
  );
}

describe('RoomPlayerPickList single pick', () => {
  it('is one Tab stop: the checked seat, else the first enabled seat', () => {
    const view = renderPicker({ kind: 'single' });
    expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual([0, -1, -1, -1]);
    view.unmount();
    renderPicker({ kind: 'single' }, [4]);
    expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual([-1, -1, -1, 0]);
  });

  it('moves and selects with the arrows, skipping disabled seats and wrapping', async () => {
    const user = userEvent.setup();
    renderPicker({ kind: 'single' });
    const radio = (name: string) => screen.getByRole('radio', { name });

    act(() => radio('1号').focus());
    expect(radio('1号')).toHaveFocus();
    expect(radio('1号')).not.toBeChecked();

    await user.keyboard('{ArrowDown}');
    expect(radio('2号')).toHaveFocus();
    expect(radio('2号')).toBeChecked();

    await user.keyboard('{ArrowRight}');
    expect(radio('4号')).toHaveFocus();
    expect(radio('4号')).toBeChecked();
    expect(radio('2号')).not.toBeChecked();

    await user.keyboard('{ArrowDown}');
    expect(radio('1号')).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(radio('4号')).toHaveFocus();
    await user.keyboard('{Home}');
    expect(radio('1号')).toBeChecked();
    await user.keyboard('{End}');
    expect(radio('4号')).toBeChecked();
    expect(screen.getAllByRole('radio').map((row) => row.tabIndex)).toEqual([-1, -1, -1, 0]);
  });

  it('is one named radio group that freezes every row while the command runs', () => {
    renderPicker(
      { kind: 'single' },
      [1],
      undefined,
      { kind: 'sheet' },
      {
        inFlight: true,
        pendingKey: 'pick',
      },
    );
    const group = screen.getByRole('radiogroup', { name: '选人' });
    expect(group).toBeDisabled();
    for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled();
  });

  it('leaves a multi pick as ordinary checkboxes, each its own Tab stop', () => {
    renderPicker({ kind: 'any' });
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toHaveAttribute('tabindex');
  });
});

describe('RoomPlayerPickList title icon', () => {
  it('draws the icon before the title, hidden from screen readers, with its tone', () => {
    renderPicker({ kind: 'single' }, [], { name: 'trophy-outline', tone: 'warning' });
    const heading = screen.getByRole('heading', { name: '选人' });
    const icon = heading.querySelector('.room-player-pick-title-icon');
    expect(icon).not.toBeNull();
    expect(heading.firstElementChild).toBe(icon);
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon).toHaveAttribute('data-tone', 'warning');
  });

  it('draws no icon when none is given', () => {
    renderPicker({ kind: 'any' });
    const heading = screen.getByRole('heading', { name: '选人' });
    expect(heading.querySelector('svg')).toBeNull();
    expect(heading).toHaveTextContent(/^选人$/);
  });
});

describe('RoomPlayerPickList shells', () => {
  it('sheet: a bottom sheet with its own title row and the selection count', () => {
    renderPicker({ kind: 'any' });
    const shell = screen.getByTestId('pick');
    expect(shell).toHaveClass('bottom-sheet');
    expect(shell).not.toHaveClass('decision-dialog');
    const title = screen.getByRole('heading', { level: 1, name: '选人' });
    expect(shell).toHaveAttribute('aria-labelledby', title.id);
    expect(shell).not.toHaveAttribute('aria-label');
    expect(screen.getByText('已选 0')).toBeInTheDocument();
    expect(screen.getByText('选择一名玩家').tagName).toBe('P');
    expect(shell.querySelector('.room-player-pick')).toHaveAttribute('data-shell', 'sheet');
    expect(shell.querySelector('.picker-sheet-footer')).not.toBeNull();
  });

  it.each([
    ['its own', 'pick'],
    ["another room key's", 'other-room-key'],
  ])(
    'holds a nomination sheet and disables cancel while %s command is in flight',
    async (_label, pendingKey) => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      renderPicker(
        { kind: 'single' },
        [1],
        undefined,
        { kind: 'sheet', onClose },
        { inFlight: true, pendingKey },
      );

      expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
      await user.keyboard('{Escape}');
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByTestId('pick')).toBeInTheDocument();
    },
  );

  it('dialog: the shared centred dialog owns the heading, hint and close key', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderPicker(
      { kind: 'single' },
      [],
      { name: 'trophy-outline', tone: 'warning' },
      {
        kind: 'dialog',
        closeLabel: '关闭选人',
        onClose,
      },
    );
    const dialog = screen.getByRole('dialog', { name: '选人' });
    expect(dialog).toHaveClass('decision-dialog');
    expect(dialog).not.toHaveClass('bottom-sheet');
    expect(dialog).toHaveAccessibleDescription('选择一名玩家');
    expect(dialog.querySelector('.room-player-pick')).toHaveAttribute('data-shell', 'dialog');
    expect(dialog).toHaveAttribute('data-ends', 'keys');
    const title = dialog.querySelector('.decision-dialog-title');
    const icon = title?.querySelector('.room-player-pick-title-icon');
    expect(icon).toHaveAttribute('data-tone', 'warning');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByText(/^已选/)).toBeNull();
    await user.click(screen.getByRole('button', { name: '关闭选人' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('dialog without a close label draws no corner close key', () => {
    renderPicker({ kind: 'any' }, [], undefined, { kind: 'dialog' });
    expect(screen.getByRole('dialog', { name: '选人' })).toBeInTheDocument();
    expect(document.querySelector('.decision-dialog-close')).toBeNull();
  });
});
