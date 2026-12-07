import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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
}: {
  readonly effectiveSeat?: number | null;
  readonly controlledSeat?: number | null;
  readonly reactionsBySeat?: Readonly<Record<number, 'flower' | 'egg' | 'tomato'>>;
  readonly drawerSeat?: number;
  /** The room group's flight the picker's submit keys read. */
  readonly flight?: KeyGroupFlight;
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
      entry={null}
    />,
    { wrapper: keyGroupWrapper(flight) },
  );
  return submit;
}

describe('DrawGuessReactionPicker', () => {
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

  it('prevents a second reaction, keeps the reason, and does not expose totals or sender names', () => {
    renderPicker({ reactionsBySeat: { 1: 'egg' } });

    expect(screen.getByRole('button', { name: '送鲜花' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '已送鸡蛋' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '已送鸡蛋' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('本轮已送出互动')).toBeInTheDocument();
    expect(screen.queryByText(/鲜花 0|鸡蛋 1|番茄 0/)).not.toBeInTheDocument();
    expect(screen.queryByText(/小满/)).not.toBeInTheDocument();
  });

  it('does not allow the drawing seat to react to their own turn', () => {
    renderPicker({ effectiveSeat: 0 });

    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(screen.getAllByRole('button').every((button) => button.hasAttribute('disabled'))).toBe(
      true,
    );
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
