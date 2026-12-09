import { act, renderHook } from '@testing-library/react';

import { type KeyGroup, pressSubmitKey, useKeyGroup } from '@/components/keyGroup';
import { KeyLook, type KeySpec } from '@/components/keyPress';

import { ROLE_VIEWED_ACTION_KEY, useRoleViewing } from '../useRoleViewing';

interface Props {
  effectiveSeat: number | null;
  identityKey: string | number | null;
  hasViewed: boolean;
  submitViewed: (actionKey: string) => Promise<boolean>;
}

/** The hook with a live key group standing in for the room's (its flight moves with the work). */
function renderViewing(initial: Props) {
  return renderHook(
    (props: Props) => ({ viewing: useRoleViewing(props), group: useKeyGroup('房间') }),
    { initialProps: initial },
  );
}

/** Presses 「知道了」 the way its key component does: a submit key through its group. */
function acknowledge(key: KeySpec, group: KeyGroup): void {
  if (key.submit === undefined) key.onClick();
  else pressSubmitKey(group, key.submit);
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => (resolve = settle));
  return { promise, resolve };
}

// The question before viewing (先问再看) is declared on the view-identity action and asked by
// the surface showing it; `open` runs once the viewer has agreed.
describe('useRoleViewing', () => {
  it('shows the card on open and records the first view on 知道了, a submit key of the group', async () => {
    const viewed = deferred<boolean>();
    const submitViewed = vi.fn(() => viewed.promise);
    const { result } = renderViewing({
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      submitViewed,
    });
    expect(result.current.viewing.isOpen).toBe(false);
    act(() => result.current.viewing.open());
    expect(result.current.viewing.isOpen).toBe(true);
    expect(result.current.viewing.entrance).toBe('first');
    expect(submitViewed).not.toHaveBeenCalled();
    act(() => acknowledge(result.current.viewing.acknowledgeKey, result.current.group));
    expect(submitViewed).toHaveBeenCalledWith(ROLE_VIEWED_ACTION_KEY);
    // Its own work runs: the key is busy, every other key of the group held, the card stays.
    expect(result.current.group.lookOf(ROLE_VIEWED_ACTION_KEY)).toBe(KeyLook.busy);
    expect(result.current.group.lookOf('other')).toBe(KeyLook.held);
    expect(result.current.viewing.isOpen).toBe(true);
    await act(async () => viewed.resolve(true));
    expect(result.current.viewing.isOpen).toBe(false);
    expect(result.current.group.lookOf(ROLE_VIEWED_ACTION_KEY)).toBe(KeyLook.idle);
    // The closing reveal still knows it was the first view.
    expect(result.current.viewing.entrance).toBe('first');
  });

  it('keeps the card open for a retry when the record fails', async () => {
    const submitViewed = vi.fn(async () => false);
    const { result } = renderViewing({
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      submitViewed,
    });
    act(() => result.current.viewing.open());
    await act(async () => acknowledge(result.current.viewing.acknowledgeKey, result.current.group));
    expect(result.current.viewing.isOpen).toBe(true);
    expect(result.current.group.lookOf(ROLE_VIEWED_ACTION_KEY)).toBe(KeyLook.idle);
  });

  it('fails fast on a press while other work runs, and the card can still be acknowledged after', async () => {
    const other = deferred<void>();
    const submitViewed = vi.fn(async () => true);
    const { result } = renderViewing({
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      submitViewed,
    });
    act(() => result.current.viewing.open());
    act(() =>
      pressSubmitKey(result.current.group, {
        key: 'other',
        label: '别的命令',
        action: () => other.promise,
      }),
    );
    // The held key is disabled on the page; a press that got here bypassed it.
    expect(result.current.group.lookOf(ROLE_VIEWED_ACTION_KEY)).toBe(KeyLook.held);
    expect(() => acknowledge(result.current.viewing.acknowledgeKey, result.current.group)).toThrow(
      '[FAIL-FAST]',
    );
    expect(submitViewed).not.toHaveBeenCalled();
    expect(result.current.viewing.isOpen).toBe(true);
    await act(async () => other.resolve());
    await act(async () => acknowledge(result.current.viewing.acknowledgeKey, result.current.group));
    expect(submitViewed).toHaveBeenCalledOnce();
    expect(result.current.viewing.isOpen).toBe(false);
  });

  it('leaves a newer card open when the record lands after the identity changed', async () => {
    const viewed = deferred<boolean>();
    const props = {
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      submitViewed: vi.fn(() => viewed.promise),
    };
    const { result, rerender } = renderViewing(props);
    act(() => result.current.viewing.open());
    act(() => acknowledge(result.current.viewing.acknowledgeKey, result.current.group));
    rerender({ ...props, identityKey: 2 });
    act(() => result.current.viewing.open());
    expect(result.current.viewing.isOpen).toBe(true);
    await act(async () => viewed.resolve(true));
    expect(result.current.viewing.isOpen).toBe(true);
  });

  it('does not let an earlier confirmation close a reopened card for the same identity', async () => {
    const viewed = deferred<boolean>();
    const props = {
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      submitViewed: vi.fn(() => viewed.promise),
    };
    const { result, rerender } = renderViewing(props);
    act(() => result.current.viewing.open());
    const submittedAcknowledgeKey = result.current.viewing.acknowledgeKey;
    act(() => acknowledge(submittedAcknowledgeKey, result.current.group));

    rerender({ ...props, hasViewed: true });
    expect(result.current.viewing.isOpen).toBe(true);
    act(() => acknowledge(result.current.viewing.acknowledgeKey, result.current.group));
    expect(result.current.viewing.isOpen).toBe(false);

    act(() => result.current.viewing.open());
    expect(result.current.viewing.isOpen).toBe(true);
    await act(async () => viewed.resolve(true));

    expect(result.current.viewing.isOpen).toBe(true);
  });

  it('reopens a viewed card without the animation and closes with an open key', () => {
    const submitViewed = vi.fn(async () => true);
    const { result } = renderViewing({
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: true,
      submitViewed,
    });
    act(() => result.current.viewing.open());
    expect(result.current.viewing.isOpen).toBe(true);
    expect(result.current.viewing.entrance).toBe('review');
    expect(result.current.viewing.acknowledgeKey.submit).toBeUndefined();
    act(() => acknowledge(result.current.viewing.acknowledgeKey, result.current.group));
    expect(result.current.viewing.isOpen).toBe(false);
    expect(submitViewed).not.toHaveBeenCalled();
  });

  it('does not reveal a stale card after the seat or deal changes', () => {
    const submitViewed = vi.fn(async () => true);
    const props = { effectiveSeat: 2, identityKey: 1, hasViewed: false, submitViewed };
    const { result, rerender } = renderViewing(props);
    // The viewer agreed to see seat 2's identity; by the time the answer arrives the seat changed.
    const openAgreedCard = result.current.viewing.open;
    rerender({ ...props, effectiveSeat: 4 });
    act(() => openAgreedCard());
    expect(result.current.viewing.isOpen).toBe(false);
    expect(submitViewed).not.toHaveBeenCalled();
  });

  it('closes an open first view on a deal change and keeps its entrance for the exit', () => {
    const props = {
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      submitViewed: vi.fn(async () => true),
    };
    const { result, rerender } = renderViewing(props);
    act(() => result.current.viewing.open());
    rerender({ ...props, identityKey: 2 });
    expect(result.current.viewing.isOpen).toBe(false);
    expect(result.current.viewing.entrance).toBe('first');
  });

  it('fails fast without a seat or a deal', () => {
    const props = {
      effectiveSeat: null,
      identityKey: 1,
      hasViewed: false,
      submitViewed: vi.fn(async () => true),
    };
    const { result, rerender } = renderViewing(props);
    expect(() => result.current.viewing.open()).toThrow('without an effective seat');
    rerender({ ...props, effectiveSeat: 1, identityKey: null });
    expect(() => result.current.viewing.open()).toThrow('without a viewable identity');
  });

  it('opens the card while other work runs: opening submits nothing', () => {
    const submitViewed = vi.fn(async () => true);
    const { result } = renderViewing({
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: true,
      submitViewed,
    });
    act(() =>
      pressSubmitKey(result.current.group, {
        key: 'other',
        label: '别的命令',
        action: () => new Promise(() => undefined),
      }),
    );
    act(() => result.current.viewing.open());
    expect(result.current.viewing.isOpen).toBe(true);
    expect(submitViewed).not.toHaveBeenCalled();
  });
});
