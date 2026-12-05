import { act, renderHook } from '@testing-library/react';

import { useZoneConfirmation } from '../useZoneConfirmation';

const IDLE: { readonly isSubmitting: boolean; readonly pendingActionKey: string | null } = {
  isSubmitting: false,
  pendingActionKey: null,
};

describe('useZoneConfirmation', () => {
  it('holds one question, submits it with its actionKey on confirm and reports cancel', async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    const cancel = vi.fn();
    const { result } = renderHook(() => useZoneConfirmation('round-1', IDLE));
    expect(result.current.interaction).toBeNull();
    act(() => {
      result.current.ask({
        context: '出局',
        title: '放逐3号？',
        confirmLabel: '确认放逐',
        actionKey: 'exile',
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
      confirmKey: { loading: false, disabled: false },
    });
    await act(async () => {
      if (result.current.interaction?.kind === 'confirm')
        result.current.interaction.confirmKey.onClick();
      await Promise.resolve();
    });
    expect(confirm).toHaveBeenCalledExactlyOnceWith('exile');
    expect(result.current.interaction).toBeNull();
    act(() => {
      result.current.ask({
        title: '放逐4号？',
        confirmLabel: '确认放逐',
        actionKey: 'exile',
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
    const { result, rerender } = renderHook(({ anchor }) => useZoneConfirmation(anchor, IDLE), {
      initialProps: { anchor: 'round-1' },
    });
    act(() => {
      result.current.ask({
        title: '放逐3号？',
        confirmLabel: '确认放逐',
        actionKey: 'exile',
        onConfirm: confirm,
      });
    });
    rerender({ anchor: 'round-2' });
    expect(result.current.interaction).toBeNull();
    rerender({ anchor: 'round-1' });
    expect(result.current.interaction).toBeNull();
  });

  it('draws its key busy while its own command runs and held while another runs', () => {
    const { result, rerender } = renderHook(
      ({ submission }) => useZoneConfirmation('round-1', submission),
      {
        initialProps: { submission: IDLE },
      },
    );
    act(() => {
      result.current.ask({
        title: '放逐3号？',
        confirmLabel: '确认放逐',
        actionKey: 'exile',
        onConfirm: vi.fn(),
      });
    });
    rerender({ submission: { isSubmitting: true, pendingActionKey: 'exile' } });
    expect(result.current.interaction).toMatchObject({
      kind: 'confirm',
      confirmKey: { loading: true, disabled: false },
    });
    rerender({ submission: { isSubmitting: true, pendingActionKey: 'other' } });
    expect(result.current.interaction).toMatchObject({
      kind: 'confirm',
      confirmKey: { loading: false, disabled: true },
    });
  });

  it('keeps the question for a retry when its command is undelivered', async () => {
    const confirm = vi
      .fn<(actionKey: string) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('undelivered'))
      .mockResolvedValueOnce(true);
    const { result } = renderHook(() => useZoneConfirmation('round-1', IDLE));
    act(() => {
      result.current.ask({
        title: '放逐3号？',
        confirmLabel: '确认放逐',
        actionKey: 'exile',
        onConfirm: confirm,
      });
    });
    await act(async () => {
      if (result.current.interaction?.kind === 'confirm')
        result.current.interaction.confirmKey.onClick();
      await Promise.resolve();
    });
    expect(result.current.interaction).toMatchObject({ kind: 'confirm', title: '放逐3号？' });
    await act(async () => {
      if (result.current.interaction?.kind === 'confirm')
        result.current.interaction.confirmKey.onClick();
      await Promise.resolve();
    });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(result.current.interaction).toBeNull();
  });
});
