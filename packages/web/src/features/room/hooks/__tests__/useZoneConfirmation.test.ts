import { act, renderHook } from '@testing-library/react';

import { useZoneConfirmation } from '../useZoneConfirmation';

describe('useZoneConfirmation', () => {
  it('holds one question, runs it on confirm and reports cancel', async () => {
    const confirm = vi.fn().mockResolvedValue(undefined);
    const cancel = vi.fn();
    const { result } = renderHook(() => useZoneConfirmation('round-1'));
    expect(result.current.interaction).toBeNull();
    act(() => {
      result.current.ask({
        context: '出局',
        title: '放逐3号？',
        confirmLabel: '确认放逐',
        onConfirm: confirm,
        onCancel: cancel,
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
        onCancel: cancel,
      });
    });
    act(() => {
      if (result.current.interaction?.kind === 'confirm') result.current.interaction.onCancel();
    });
    expect(cancel).toHaveBeenCalledOnce();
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

  it('holds the question busy while its answer runs, and keeps it for a retry when it rejects', async () => {
    let settle: (ok: boolean) => void = () => undefined;
    const confirm = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          settle = (ok) => (ok ? resolve() : reject(new Error('rejected')));
        }),
    );
    const { result } = renderHook(() => useZoneConfirmation('round-1'));
    act(() => {
      result.current.ask({ title: '放逐3号？', confirmLabel: '确认放逐', onConfirm: confirm });
    });
    act(() => {
      if (result.current.interaction?.kind === 'confirm') result.current.interaction.onConfirm();
    });
    expect(result.current.interaction).toMatchObject({ kind: 'confirm', isSubmitting: true });
    await act(async () => {
      settle(false);
      await Promise.resolve();
    });
    expect(result.current.interaction).toMatchObject({ kind: 'confirm', isSubmitting: false });
    act(() => {
      if (result.current.interaction?.kind === 'confirm') result.current.interaction.onConfirm();
    });
    await act(async () => {
      settle(true);
      await Promise.resolve();
    });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(result.current.interaction).toBeNull();
  });
});
