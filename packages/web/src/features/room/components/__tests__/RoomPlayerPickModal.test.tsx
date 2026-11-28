/** Keyboard contract of the shared seat picker: a single pick is a radio group with one Tab stop. */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  RoomPlayerPickModal,
  type RoomPlayerPickMode,
  type RoomPlayerPickTitleIcon,
} from '../RoomPlayerPickModal';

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
) {
  return render(
    <RoomPlayerPickModal
      title="选人"
      titleIcon={titleIcon}
      hint="选择一名玩家"
      mode={mode}
      initialSelection={initialSelection}
      players={players}
      isSubmitting={false}
      confirmLabel="确认"
      onConfirm={() => undefined}
      onClose={() => undefined}
      testIds={{ modal: 'pick', row: (seat) => `pick-${seat}` }}
    />,
  );
}

describe('RoomPlayerPickModal single pick', () => {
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

  it('leaves a multi pick as ordinary checkboxes, each its own Tab stop', () => {
    renderPicker({ kind: 'any' });
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toHaveAttribute('tabindex');
  });
});

describe('RoomPlayerPickModal title icon', () => {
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
