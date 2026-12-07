import { act, renderHook } from '@testing-library/react';

import { useZoneConfirmation } from '../useZoneConfirmation';

describe('useZoneConfirmation', () => {
  it('holds one question, runs it on confirm and drops it on cancel', async () => {
    const confirm = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useZoneConfirmation('round-1'));
    expect(result.current.interaction).toBeNull();
    act(() => {
      result.current.ask({
        context: '出局',
        title: '放逐3号？',
        confirmLabel: '确认放逐',
        onConfirm: confirm,
      });
    });
    expect(result.current.interaction).toMatchObject({
      kind: 'confirm',
      context: '出局',
      title: '放逐3号？',
      confirmLabel: '确认放逐',
      tone: 'default',
      isSubmitting: false,
    });
    await act(async () => {
      if (result.current.interaction?.kind === 'confirm') result.current.interaction.onConfirm();
      await Promise.resolve();
    });
    expect(confirm).toHaveBeenCalledOnce();
    expect(result.current.interaction).toBeNull();
    act(() => {
      result.current.ask({
        title: '放逐4号？',
        confirmLabel: '确认放逐',
        onConfirm: confirm,
      });
    });
    expect(result.current.interaction).not.toBeNull();
    act(() => {
      if (result.current.interaction?.kind === 'confirm') result.current.interaction.onCancel();
    });
    expect(result.current.interaction).toBeNull();
  });

  it('drops a question once the context it was asked in is gone', () => {
    const confirm = vi.fn();
    const { result, rerender } = renderHook(({ anchor }) => useZoneConfirmation(anchor), {
      initialProps: { anchor: 'round-1' },
    });
    act(() => {
      result.current.ask({ title: '放逐3号？', confirmLabel: '确认放逐', onConfirm: confirm });
    });
    rerender({ anchor: 'round-2' });
    expect(result.current.interaction).toBeNull();
    rerender({ anchor: 'round-1' });
    expect(result.current.interaction).toBeNull();
  });
});
