/**
 * The room-code entry (hierarchy plan A6 decision 5, A7): the box the next digit goes into is
 * marked, and 加入 reads as unavailable until four digits are in, yet still says why when pressed.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TESTIDS } from '@/testids';

import { JoinRoomDialog } from '../JoinRoomDialog';

function digitBoxes(): HTMLElement[] {
  return [
    ...screen.getByTestId(TESTIDS.joinRoomDialog).querySelectorAll<HTMLElement>('.join-code-digit'),
  ];
}

function activeBoxes(): number[] {
  return digitBoxes().flatMap((box, index) => (box.hasAttribute('data-active') ? [index] : []));
}

describe('JoinRoomDialog', () => {
  it('marks the box the next digit goes into, and none once all four are in', async () => {
    const user = userEvent.setup();
    render(<JoinRoomDialog open onClose={vi.fn()} onJoin={vi.fn()} />);

    expect(activeBoxes()).toEqual([0]);
    await user.click(screen.getByTestId(TESTIDS.numpadKey('5')));
    expect(activeBoxes()).toEqual([1]);
    for (const digit of ['7', '1', '9']) {
      await user.click(screen.getByTestId(TESTIDS.numpadKey(digit)));
    }
    expect(activeBoxes()).toEqual([]);
    await user.click(screen.getByRole('button', { name: '退格' }));
    expect(activeBoxes()).toEqual([3]);
    await user.click(screen.getByRole('button', { name: '清空' }));
    expect(activeBoxes()).toEqual([0]);
  });

  it('keeps 加入 aria-disabled but pressable until the code is complete', async () => {
    const user = userEvent.setup();
    const onJoin = vi.fn();
    render(<JoinRoomDialog open onClose={vi.fn()} onJoin={onJoin} />);
    const join = screen.getByTestId(TESTIDS.joinRoomSubmitButton);

    await user.click(screen.getByTestId(TESTIDS.numpadKey('5')));
    expect(join).toHaveAttribute('aria-disabled', 'true');
    expect(join).toBeEnabled();
    await user.click(join);
    expect(screen.getByTestId(TESTIDS.joinRoomError)).toHaveTextContent('还差 3 位');
    expect(onJoin).not.toHaveBeenCalled();

    await user.click(screen.getByTestId(TESTIDS.numpadKey('7')));
    expect(screen.getByTestId(TESTIDS.joinRoomError)).toHaveTextContent('还差 2 位');
    await user.click(screen.getByTestId(TESTIDS.numpadKey('1')));
    await user.click(screen.getByTestId(TESTIDS.numpadKey('9')));
    expect(screen.queryByTestId(TESTIDS.joinRoomError)).toBeNull();
    await user.click(screen.getByRole('button', { name: '退格' }));
    expect(screen.queryByTestId(TESTIDS.joinRoomError)).toBeNull();
    await user.click(join);
    expect(screen.getByTestId(TESTIDS.joinRoomError)).toHaveTextContent('还差 1 位');
    await user.click(screen.getByTestId(TESTIDS.numpadKey('9')));
    expect(join).toHaveAttribute('aria-disabled', 'false');
    await user.click(join);
    expect(onJoin).toHaveBeenCalledTimes(1);
    expect(onJoin).toHaveBeenCalledWith('5719');
  });

  it('ends an attempt on clear or completion but still rejects a leading zero on submit', async () => {
    const user = userEvent.setup();
    const onJoin = vi.fn();
    render(<JoinRoomDialog open onClose={vi.fn()} onJoin={onJoin} />);
    const join = screen.getByTestId(TESTIDS.joinRoomSubmitButton);
    const output = screen.getByRole('status');
    expect(output).toHaveTextContent(/^房间号：未输入$/);
    await user.click(join);
    expect(screen.getByTestId(TESTIDS.joinRoomError)).toHaveTextContent('还差 4 位');
    await user.click(screen.getByTestId(TESTIDS.numpadKey('0')));
    expect(output).toHaveTextContent(/^房间号：0，还差 3 位$/);
    await user.click(screen.getByRole('button', { name: '清空' }));
    expect(screen.queryByTestId(TESTIDS.joinRoomError)).toBeNull();
    for (const digit of '0719') await user.click(screen.getByTestId(TESTIDS.numpadKey(digit)));
    expect(screen.queryByTestId(TESTIDS.joinRoomError)).toBeNull();
    await user.click(join);
    expect(screen.getByTestId(TESTIDS.joinRoomError)).toHaveTextContent('房间号首位不能是 0');
    expect(screen.getByRole('status')).toBe(output);
    expect(output).toHaveTextContent(/^房间号：0 7 1 9，房间号首位不能是 0$/);
    await user.click(screen.getByRole('button', { name: '退格' }));
    expect(output).toHaveTextContent(/^房间号：0 7 1，还差 1 位$/);
    expect(onJoin).not.toHaveBeenCalled();
  });
});
