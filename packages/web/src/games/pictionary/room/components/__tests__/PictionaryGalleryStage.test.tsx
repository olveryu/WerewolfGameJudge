/**
 * 全部揭晓 is confirmed first: the confirmation only asks, the finish command runs on the key, which
 * stays busy while the other playback keys are held, and the group is free again once it settles.
 */

import type { PictionaryState } from '@game-judge/game-engine/games/pictionary/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { confirmAction } from '@/features/room/confirm';
import { playPictionaryTestRound } from '@/test-utils/pictionaryState';

import type { PictionaryCommandSubmission } from '../../hooks/usePictionaryRoomState';
import { PICTIONARY_ACTION_KEYS } from '../../pictionaryActionKeys';
import { PictionaryGalleryStage } from '../PictionaryGalleryStage';

vi.mock('@/features/room/confirm', () => ({ confirmAction: vi.fn() }));
// The album entries load drawings over the network; the playback keys are what is under test.
vi.mock('../PictionaryGalleryEntryView', () => ({ PictionaryGalleryEntryView: () => null }));

function galleryState(): PictionaryState {
  return playPictionaryTestRound({ stopAt: { stepIndex: 3, phase: 'gallery' } });
}

describe('PictionaryGalleryStage 全部揭晓', () => {
  it('runs the finish on its own key after the confirmation and holds the other keys', async () => {
    const state = galleryState();
    const submit = vi.fn(async () => true);
    const queryClient = new QueryClient();
    const stage = (submission: PictionaryCommandSubmission) => (
      <QueryClientProvider client={queryClient}>
        <PictionaryGalleryStage
          state={state}
          isHost
          submit={submit}
          submission={submission}
          remainingSeconds={null}
          isOverdue={false}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(stage({ isSubmitting: false, pendingActionKey: null }));

    await userEvent.click(screen.getByRole('button', { name: '全部揭晓' }));
    expect(submit).not.toHaveBeenCalled();
    const confirmation = vi.mocked(confirmAction).mock.calls[0]?.[0];
    if (confirmation === undefined) throw new Error('全部揭晓 asked no confirmation');
    act(() => confirmation.onConfirm());
    expect(submit).toHaveBeenCalledWith(
      '全部揭晓',
      expect.objectContaining({ type: 'pictionary.gallery.finish' }),
      { durable: true, actionKey: PICTIONARY_ACTION_KEYS.galleryFinish },
    );

    rerender(stage({ isSubmitting: true, pendingActionKey: PICTIONARY_ACTION_KEYS.galleryFinish }));
    const finish = screen.getByRole('button', { name: '全部揭晓' });
    expect(finish).toHaveAttribute('aria-busy', 'true');
    expect(finish).toHaveAttribute('aria-disabled', 'true');
    expect(finish).toBeEnabled();
    expect(screen.getByRole('button', { name: '下一项' })).toBeDisabled();

    // A failed finish is presented by the room submission; the keys are free again.
    rerender(stage({ isSubmitting: false, pendingActionKey: null }));
    expect(screen.getByRole('button', { name: '全部揭晓' })).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button', { name: '下一项' })).toBeEnabled();
  });
});
