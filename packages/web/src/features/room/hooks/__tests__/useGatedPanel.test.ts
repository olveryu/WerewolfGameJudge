/**
 * useGatedPanel: the panel shows while wanted and gated open, resets when the gate closes it, and
 * reports that closure once, after the commit (never from render, so StrictMode does not double it).
 * Opening it while the gate is closed is a projection bug and throws a room invariant; an open taken
 * while the gate held and called after it closed is inert.
 */
import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';

import { InvariantError } from '@/utils/invariantError';

import { useGatedPanel } from '../useGatedPanel';

function renderPanel(onClosedByGate: () => void) {
  return renderHook(
    ({ isGateOpen }) =>
      useGatedPanel({
        isGateOpen,
        scope: { gameType: 'werewolf', phase: 'day' },
        actionKey: 'sheriff-open-vote',
        onClosedByGate,
      }),
    { initialProps: { isGateOpen: true }, wrapper: StrictMode },
  );
}

describe('useGatedPanel', () => {
  it('ignores a late close after a manual reopen within the same decision', () => {
    const { result } = renderPanel(vi.fn());
    act(result.current.open);
    const previous = result.current;
    act(previous.close);
    act(result.current.open);
    act(previous.close);
    expect(result.current.isOpen).toBe(true);
  });
  it('drops a ballot across a missed reveal even if the viewer can vote in both rounds', () => {
    const onClosedByGate = vi.fn();
    const { result, rerender } = renderHook(
      (decisionId: string) =>
        useGatedPanel({
          decisionId,
          isGateOpen: true,
          actionKey: 'vote',
          scope: { gameType: 'werewolf', phase: 'day' },
          onClosedByGate,
        }),
      { initialProps: 'first', wrapper: StrictMode },
    );
    const first = result.current;
    act(first.open);
    rerender('runoff');
    expect(result.current.isOpen).toBe(false);
    expect(onClosedByGate).toHaveBeenCalledOnce();
    act(first.open);
    expect(result.current.isOpen).toBe(false);
    act(result.current.open);
    act(first.close);
    expect(result.current.isOpen).toBe(true);
  });

  it('reports a gate closing the open panel exactly once, and does not reopen later', () => {
    const onClosedByGate = vi.fn();
    const { result, rerender } = renderPanel(onClosedByGate);
    act(() => result.current.open());
    expect(result.current.isOpen).toBe(true);

    rerender({ isGateOpen: false });
    expect(result.current.isOpen).toBe(false);
    expect(onClosedByGate).toHaveBeenCalledTimes(1);

    rerender({ isGateOpen: true });
    expect(result.current.isOpen).toBe(false);
    expect(onClosedByGate).toHaveBeenCalledTimes(1);
  });

  it('reports nothing when the viewer closed it before the gate closed', () => {
    const onClosedByGate = vi.fn();
    const { result, rerender } = renderPanel(onClosedByGate);
    act(() => result.current.open());
    act(() => result.current.close());
    rerender({ isGateOpen: false });
    expect(onClosedByGate).not.toHaveBeenCalled();
  });

  it('ignores an open taken while the gate held and called after it closed', () => {
    // The key and the gate come from one render, so a press can only hold the open of a render
    // whose gate was open. Called after the gate dropped, that open neither throws nor shows the
    // panel nor reports a gate closure, and the panel does not appear when the gate opens again.
    const onClosedByGate = vi.fn();
    const { result, rerender } = renderPanel(onClosedByGate);
    const panelFromGateOpenRender = result.current;
    rerender({ isGateOpen: false });

    act(() => panelFromGateOpenRender.open());
    expect(result.current.isOpen).toBe(false);
    expect(onClosedByGate).not.toHaveBeenCalled();

    rerender({ isGateOpen: true });
    expect(result.current.isOpen).toBe(false);
    expect(onClosedByGate).not.toHaveBeenCalled();
  });

  it('fails fast naming the game, phase and key when opened with the gate closed', () => {
    const { result, rerender } = renderPanel(vi.fn());
    rerender({ isGateOpen: false });
    const { open } = result.current;
    expect(open).toThrow(InvariantError);
    expect(open).toThrow(
      expect.objectContaining({
        message: 'Gated panel opened while its gate is closed',
        context: {
          game: 'werewolf',
          phase: 'day',
          step: null,
          rule: 'gated-panel-open',
          keys: ['sheriff-open-vote'],
        },
      }),
    );
    expect(result.current.isOpen).toBe(false);
  });
});
