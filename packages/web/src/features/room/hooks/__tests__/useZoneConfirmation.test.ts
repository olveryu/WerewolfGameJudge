import { act, renderHook } from '@testing-library/react';

import { KeyLook, keyLookOf, type SubmitKey } from '@/components/keyPress';

import type { RoomZoneInteraction } from '../../model/RoomActionZone';
import { useZoneConfirmation } from '../useZoneConfirmation';

/** The confirm key of the pending question: a room submit key. */
function confirmSubmit(interaction: RoomZoneInteraction | null): SubmitKey {
  const submit = interaction?.kind === 'confirm' ? interaction.confirmKey.submit : undefined;
  if (submit === undefined) throw new Error('Expected a pending confirmation with a submit key');
  return submit;
}

describe('useZoneConfirmation', () => {
  it('does not let a late success or a retained confirm answer a reopened question', async () => {
    let finish!: (accepted: boolean) => void;
    const pending = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    const request = {
      title: 'private target',
      actionKey: 'private action',
      confirmLabel: 'confirm',
      onConfirm: vi.fn(() => pending),
    };
    const { result } = renderHook(() => useZoneConfirmation('same'));
    act(() => result.current.ask(request));
    const previous = confirmSubmit(result.current.interaction);
    const work = previous.action();
    act(() => result.current.clear());
    act(() => result.current.ask(request));
    await act(async () => {
      finish(true);
      await work;
      await previous.action();
    });
    expect(request.onConfirm).toHaveBeenCalledOnce();
    expect(result.current.interaction).not.toBeNull();
  });
  it('holds one question, submits it with its actionKey on confirm and drops it on cancel', async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    const { result } = renderHook(() => useZoneConfirmation('round-1'));
    expect(result.current.interaction).toBeNull();
    act(() => {
      result.current.ask({
        context: '出局',
        title: '放逐3号？',
        confirmLabel: '确认放逐',
        actionKey: 'exile',
        onConfirm: confirm,
      });
    });
    expect(result.current.interaction).toMatchObject({
      kind: 'confirm',
      context: '出局',
      title: '放逐3号？',
      confirmLabel: '确认放逐',
      tone: 'default',
    });
    expect(confirmSubmit(result.current.interaction)).toMatchObject({
      key: 'exile',
      label: '确认放逐',
    });
    await act(async () => {
      await confirmSubmit(result.current.interaction).action();
    });
    expect(confirm).toHaveBeenCalledExactlyOnceWith('exile');
    expect(result.current.interaction).toBeNull();
    act(() => {
      result.current.ask({
        title: '放逐4号？',
        confirmLabel: '确认放逐',
        actionKey: 'exile',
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

  it('names its key by the actionKey, so the room group draws it busy for its own command', () => {
    const { result } = renderHook(() => useZoneConfirmation('round-1'));
    act(() => {
      result.current.ask({
        title: '放逐3号？',
        confirmLabel: '确认放逐',
        actionKey: 'exile',
        onConfirm: vi.fn(),
      });
    });
    const key = confirmSubmit(result.current.interaction).key;
    expect(keyLookOf({ inFlight: true, pendingKey: 'exile' }, key)).toBe(KeyLook.busy);
    expect(keyLookOf({ inFlight: true, pendingKey: 'other' }, key)).toBe(KeyLook.held);
  });

  it('keeps the question for a retry when its command is undelivered', async () => {
    const confirm = vi
      .fn<(actionKey: string) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('undelivered'))
      .mockResolvedValueOnce(true);
    const { result } = renderHook(() => useZoneConfirmation('round-1'));
    act(() => {
      result.current.ask({
        title: '放逐3号？',
        confirmLabel: '确认放逐',
        actionKey: 'exile',
        onConfirm: confirm,
      });
    });
    await act(async () => {
      await confirmSubmit(result.current.interaction).action();
    });
    expect(result.current.interaction).toMatchObject({ kind: 'confirm', title: '放逐3号？' });
    await act(async () => {
      await confirmSubmit(result.current.interaction).action();
    });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(result.current.interaction).toBeNull();
  });
});
