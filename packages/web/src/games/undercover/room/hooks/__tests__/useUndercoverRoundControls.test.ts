/**
 * The word card's reveal inputs from the round controls: the entrance fixed at open from the
 * server's confirmedSeats and kept through the close, and the open card's identity kept across
 * snapshots (the reveal holds it by reference through its exit).
 */
import type { UndercoverState } from '@game-judge/game-engine/games/undercover/public';
import { act, renderHook } from '@testing-library/react';

import { testKeyGroup } from '@/test-utils/keyGroup';
import { playUndercoverTestRound } from '@/test-utils/undercoverState';

import { useUndercoverRoundControls } from '../useUndercoverRoundControls';

function renderControls(initial: UndercoverState) {
  return renderHook(
    ({ state }: { state: UndercoverState }) =>
      useUndercoverRoundControls({
        selectionTask: undefined,
        state,
        userId: 'host',
        controlledSeat: null,
        submit: vi.fn(() => Promise.resolve(true)),
        commands: testKeyGroup(),
      }),
    { initialProps: { state: initial } },
  );
}

describe('useUndercoverRoundControls word-card reveal', () => {
  it('keeps a reopened card when a previous close callback fires', () => {
    const { result } = renderControls(playUndercoverTestRound('viewing'));
    act(() => result.current.openCard());
    const previous = result.current.closeCard;
    act(() => previous());
    act(() => result.current.openCard());
    act(() => previous());
    expect(result.current.card).not.toBeNull();
  });

  it('opens an unconfirmed card with the first entrance and keeps it after the close', () => {
    const hook = renderControls(playUndercoverTestRound('viewing'));

    act(() => hook.result.current.openCard());
    expect(hook.result.current.card).not.toBeNull();
    expect(hook.result.current.entrance).toBe('first');

    act(() => hook.result.current.closeCard());
    expect(hook.result.current.card).toBeNull();
    expect(hook.result.current.entrance).toBe('first');
  });

  it('opens a confirmed card with the review entrance', () => {
    const hook = renderControls(playUndercoverTestRound('ongoing'));

    act(() => hook.result.current.openCard());
    expect(hook.result.current.entrance).toBe('review');
  });

  it('keeps the open card the same object across a new snapshot of the same round', () => {
    const state = playUndercoverTestRound('viewing');
    const hook = renderControls(state);
    act(() => hook.result.current.openCard());
    const opened = hook.result.current.card;

    hook.rerender({ state: { ...state } });
    expect(hook.result.current.card).toBe(opened);
  });
});
