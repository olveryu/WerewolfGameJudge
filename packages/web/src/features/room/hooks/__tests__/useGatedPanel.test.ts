/**
 * useGatedPanel: the panel shows while wanted and gated open, resets when the gate closes it, and
 * reports that closure once, after the commit (never from render, so StrictMode does not double it).
 */
import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';

import { useGatedPanel } from '../useGatedPanel';

function renderPanel(onClosedByGate: () => void) {
  return renderHook(({ isGateOpen }) => useGatedPanel({ isGateOpen, onClosedByGate }), {
    initialProps: { isGateOpen: true },
    wrapper: StrictMode,
  });
}

describe('useGatedPanel', () => {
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
});
