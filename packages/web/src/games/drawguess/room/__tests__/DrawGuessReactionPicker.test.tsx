import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import { keyGroupWrapper } from '@/test-utils/keyGroup';

import { DrawGuessReactionPicker } from '../components/DrawGuessReactionPicker';
import type { DrawGuessRoomScreenState } from '../hooks/useDrawGuessRoomState';

function renderPicker({
  effectiveSeat = 1,
  controlledSeat = null,
  reactionsBySeat = {},
  drawerSeat = 0,
  flight = IDLE_KEY_GROUP_FLIGHT,
  entry = null,
  reveal = false,
}: {
  readonly effectiveSeat?: number | null;
  readonly controlledSeat?: number | null;
  readonly reactionsBySeat?: Readonly<Record<number, 'flower' | 'egg' | 'tomato'>>;
  readonly drawerSeat?: number;
  /** The room group's flight the picker's submit keys read. */
  readonly flight?: KeyGroupFlight;
  /** The guess log entry of the narrow drawing layout; null renders the chips' own row. */
  readonly entry?: ReactNode | null;
  readonly reveal?: boolean;
} = {}) {
  const submit = vi.fn<DrawGuessRoomScreenState['submit']>().mockResolvedValue(true);
  render(
    <DrawGuessReactionPicker
      drawerSeat={drawerSeat}
      reactionsBySeat={reactionsBySeat}
      effectiveSeat={effectiveSeat}
      controlledSeat={controlledSeat}
      phaseRevision={7}
      turnIndex={3}
      submit={submit}
      entry={entry}
      reveal={reveal}
    />,
    { wrapper: keyGroupWrapper(flight) },
  );
  return submit;
}

describe('DrawGuessReactionPicker', () => {
  it('keeps full-size gifts separate from the guess log entry', () => {
    renderPicker({ reactionsBySeat: { 1: 'egg' }, entry: <button type="button">记录</button> });

    const group = screen.getByRole('group', { name: '本轮互动' });
    const chips = within(group).getAllByRole('button');
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      '送鲜花',
      '送鸡蛋',
      '送番茄',
    ]);
    expect(chips.map((chip) => chip.textContent)).toEqual(['鲜花', '鸡蛋', '番茄']);
    expect(chips.every((chip) => !chip.hasAttribute('data-size'))).toBe(true);
    expect(within(group).queryByRole('button', { name: '记录' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '记录' })).toBeInTheDocument();
  });

  it('draws full-height chips without a size on their own row', () => {
    renderPicker();

    const chips = within(screen.getByRole('group', { name: '本轮互动' })).getAllByRole('button');
    expect(chips.every((chip) => !chip.hasAttribute('data-size'))).toBe(true);
  });

  it('sends one reaction with the current phase and turn, preserving host takeover', async () => {
    const user = userEvent.setup();
    const submit = renderPicker({ effectiveSeat: 2, controlledSeat: 2 });

    await user.click(screen.getByRole('button', { name: '送鲜花' }));

    expect(submit).toHaveBeenCalledWith(
      '送出鲜花',
      {
        type: 'drawguess.reaction.send',
        phaseRevision: 7,
        turnIndex: 3,
        reaction: 'flower',
      },
      { actionKey: 'drawguess-reaction-flower', controlledSeat: 2 },
    );
  });

  it('shows a sent reaction on its key alone and does not expose totals or sender names', () => {
    renderPicker({ reactionsBySeat: { 1: 'egg' } });

    expect(screen.getByRole('button', { name: '送鲜花' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '送鸡蛋' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '送番茄' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /已送/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '送鸡蛋' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('本轮已送出互动')).not.toBeInTheDocument();
    expect(screen.queryByText(/鲜花 0|鸡蛋 1|番茄 0/)).not.toBeInTheDocument();
    expect(screen.queryByText(/小满/)).not.toBeInTheDocument();
  });

  it.each([
    ['the drawing seat', { effectiveSeat: 0 }],
    ['an unseated viewer', { effectiveSeat: null }],
    ['a guesser who has not reacted', {}],
  ])('renders no reaction rule sentence for %s', (_, props) => {
    renderPicker(props);

    for (const sentence of [
      '画手不能给本轮作画送互动',
      '入座后可送出一次互动',
      '非画手每人每轮可送出一次互动',
    ]) {
      expect(screen.queryByText(sentence)).not.toBeInTheDocument();
    }
  });

  it('does not allow the drawing seat to react to their own turn', () => {
    renderPicker({ effectiveSeat: 0, entry: <button type="button">记录</button> });
    expect(screen.queryByRole('group', { name: '本轮互动' })).toBeNull();
    expect(screen.getByRole('button', { name: '记录' })).toBeEnabled();
  });

  it('shows only read-only counts to the artist on reveal', () => {
    renderPicker({ effectiveSeat: 0, reveal: true, reactionsBySeat: { 1: 'egg', 2: 'egg' } });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('鸡蛋')).toHaveTextContent('鸡蛋2');
    expect(screen.getByText('鲜花')).toHaveTextContent('鲜花0');
  });

  it('keeps the in-flight reaction busy, not disabled, and holds the others', async () => {
    const user = userEvent.setup();
    const submit = renderPicker({
      flight: { inFlight: true, pendingKey: 'drawguess-reaction-flower' },
    });

    const flower = screen.getByRole('button', { name: '送鲜花' });
    expect(flower).toHaveAttribute('aria-busy', 'true');
    expect(flower).toHaveAttribute('aria-disabled', 'true');
    expect(flower).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '送鸡蛋' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '送番茄' })).toBeDisabled();
    await user.click(flower);
    expect(submit).not.toHaveBeenCalled();
  });
});
