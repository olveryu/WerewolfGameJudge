import { act, renderHook } from '@testing-library/react';

import { IDLE_KEY_GROUP_FLIGHT } from '@/components/keyPress';
import { testKeyGroup } from '@/test-utils/keyGroup';

import { useRoleViewing } from '../useRoleViewing';

interface Props {
  effectiveSeat: number | null;
  identityKey: string | number | null;
  hasViewed: boolean;
  /** Whether another room command is in flight (the room's group, frozen for the render). */
  isSubmitting: boolean;
  submitViewed: () => Promise<boolean>;
}

function renderViewing(initial: Props) {
  return renderHook(
    ({ isSubmitting, ...props }: Props) =>
      useRoleViewing({
        ...props,
        commands: testKeyGroup(
          isSubmitting ? { inFlight: true, pendingKey: 'other-command' } : IDLE_KEY_GROUP_FLIGHT,
        ),
      }),
    {
      initialProps: initial,
    },
  );
}

// The question before viewing (先问再看) is declared on the view-identity action and asked by
// the surface showing it; `open` runs once the viewer has agreed.
describe('useRoleViewing', () => {
  it('shows the card on open and records the first view only after acknowledgement', async () => {
    let resolveViewed: (value: boolean) => void = () => undefined;
    const submitViewed = vi.fn(() => new Promise<boolean>((resolve) => (resolveViewed = resolve)));
    const { result } = renderViewing({
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      isSubmitting: false,
      submitViewed,
    });
    expect(result.current.isOpen).toBe(false);
    act(() => result.current.open());
    expect(result.current.isOpen).toBe(true);
    expect(result.current.entrance).toBe('first');
    expect(submitViewed).not.toHaveBeenCalled();
    act(() => result.current.close());
    expect(result.current.isPending).toBe(true);
    expect(submitViewed).toHaveBeenCalledTimes(1);
    await act(async () => resolveViewed(true));
    expect(result.current.isOpen).toBe(false);
    // The closing reveal still knows it was the first view.
    expect(result.current.entrance).toBe('first');
  });

  it('keeps the card open when acknowledgement fails', async () => {
    const submitViewed = vi.fn(async () => false);
    const { result } = renderViewing({
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      isSubmitting: false,
      submitViewed,
    });
    act(() => result.current.open());
    await act(async () => result.current.close());
    expect(result.current.isOpen).toBe(true);
    expect(result.current.isPending).toBe(false);
  });

  it('reopens a viewed card without the animation and closes without another submission', async () => {
    const submitViewed = vi.fn(async () => true);
    const { result } = renderViewing({
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: true,
      isSubmitting: false,
      submitViewed,
    });
    act(() => result.current.open());
    expect(result.current.isOpen).toBe(true);
    expect(result.current.entrance).toBe('review');
    act(() => result.current.close());
    expect(result.current.isOpen).toBe(false);
    expect(submitViewed).not.toHaveBeenCalled();
  });

  it('does not reveal a stale card after the seat or deal changes', async () => {
    const submitViewed = vi.fn(async () => true);
    const props = {
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      isSubmitting: false,
      submitViewed,
    };
    const { result, rerender } = renderViewing(props);
    // The viewer agreed to see seat 2's identity; by the time the answer arrives the seat changed.
    const openAgreedCard = result.current.open;
    rerender({ ...props, effectiveSeat: 4 });
    act(() => openAgreedCard());
    expect(result.current.isOpen).toBe(false);
    expect(submitViewed).not.toHaveBeenCalled();
  });

  it('closes an open first view on a deal change and keeps its entrance for the exit', () => {
    const props = {
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      isSubmitting: false,
      submitViewed: vi.fn(async () => true),
    };
    const { result, rerender } = renderViewing(props);
    act(() => result.current.open());
    rerender({ ...props, identityKey: 2 });
    expect(result.current.isOpen).toBe(false);
    expect(result.current.entrance).toBe('first');
  });

  it('fails fast without a seat or a deal', () => {
    const props = {
      effectiveSeat: null,
      identityKey: 1,
      hasViewed: false,
      isSubmitting: false,
      submitViewed: vi.fn(async () => true),
    };
    const { result, rerender } = renderViewing(props);
    expect(() => result.current.open()).toThrow('without an effective seat');
    rerender({ ...props, effectiveSeat: 1, identityKey: null });
    expect(() => result.current.open()).toThrow('without a viewable identity');
  });

  it('disables acknowledgement while another command is in flight and recovers from a lock race', async () => {
    const submitViewed = vi.fn(async () => {
      throw new Error('Room operation is already in progress');
    });
    const props = {
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: false,
      isSubmitting: false,
      submitViewed,
    };
    const { result, rerender } = renderViewing(props);

    act(() => result.current.open());
    expect(result.current.isConfirmationDisabled).toBe(false);

    rerender({ ...props, isSubmitting: true });
    expect(result.current.isConfirmationDisabled).toBe(true);
    act(() => result.current.close());
    expect(submitViewed).not.toHaveBeenCalled();

    rerender(props);
    await act(async () => result.current.close());
    expect(result.current.isPending).toBe(false);
    expect(result.current.isOpen).toBe(true);
    expect(submitViewed).toHaveBeenCalledOnce();
  });

  it('opens the card while another command is in flight: opening submits nothing', () => {
    const submitViewed = vi.fn(async () => true);
    const { result } = renderViewing({
      effectiveSeat: 2,
      identityKey: 1,
      hasViewed: true,
      isSubmitting: true,
      submitViewed,
    });
    act(() => result.current.open());
    expect(result.current.isOpen).toBe(true);
    expect(submitViewed).not.toHaveBeenCalled();
  });
});
