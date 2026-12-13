/**
 * 全部揭晓 is confirmed first: the confirmation only asks, the finish command runs on the key, which
 * stays busy while the other playback keys are held, and the group is free again once it settles.
 */

import type { PictionaryState } from '@game-judge/game-engine/games/pictionary/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { KeyGroupProvider } from '@/components/keyGroup';
import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import { confirmAction } from '@/features/room/confirm';
import { testKeyGroup } from '@/test-utils/keyGroup';
import { playPictionaryTestRound } from '@/test-utils/pictionaryState';
import { TESTIDS } from '@/testids';

import { PICTIONARY_ACTION_KEYS } from '../../pictionaryActionKeys';
import { PictionaryEndedStage, PictionaryGalleryStage } from '../PictionaryGalleryStage';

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
    // The room's group, at the flight the room is in.
    const stage = (flight: KeyGroupFlight) => (
      <QueryClientProvider client={queryClient}>
        <KeyGroupProvider group={testKeyGroup(flight)}>
          <PictionaryGalleryStage
            state={state}
            isHost
            submit={submit}
            remainingSeconds={null}
            isOverdue={false}
          />
        </KeyGroupProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(stage(IDLE_KEY_GROUP_FLIGHT));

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

    rerender(stage({ inFlight: true, pendingKey: PICTIONARY_ACTION_KEYS.galleryFinish }));
    const finish = screen.getByRole('button', { name: '全部揭晓' });
    expect(finish).toHaveAttribute('aria-busy', 'true');
    expect(finish).toHaveAttribute('aria-disabled', 'true');
    expect(finish).toBeEnabled();
    expect(screen.getByRole('button', { name: '下一项' })).toBeDisabled();

    // A failed finish is presented by the room submission; the group is free again.
    rerender(stage(IDLE_KEY_GROUP_FLIGHT));
    expect(screen.getByRole('button', { name: '全部揭晓' })).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button', { name: '下一项' })).toBeEnabled();
  });
});

describe('PictionaryGalleryStage heading', () => {
  const renderStage = (state: PictionaryState) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <KeyGroupProvider group={testKeyGroup(IDLE_KEY_GROUP_FLIGHT)}>
          <PictionaryGalleryStage
            state={state}
            isHost
            submit={vi.fn(async () => true)}
            remainingSeconds={12}
            isOverdue={false}
          />
        </KeyGroupProvider>
      </QueryClientProvider>,
    );

  it('names whose relay it is, with the entry countdown', () => {
    renderStage(galleryState());
    expect(screen.getByRole('heading', { name: /^\S+的接龙$/ })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.galleryAlbumEyebrow)).toHaveTextContent(/^第 1 \/ 4 本画册$/);
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveAccessibleName('本条剩余 12 秒');
  });

  it('drops the countdown and the page position once the round ends', () => {
    render(
      <KeyGroupProvider group={testKeyGroup(IDLE_KEY_GROUP_FLIGHT)}>
        <PictionaryEndedStage state={playPictionaryTestRound()} openReview={vi.fn()} />
      </KeyGroupProvider>,
    );
    expect(screen.queryByTestId(TESTIDS.roomStageTimer)).not.toBeInTheDocument();
    expect(
      screen.queryByTestId(TESTIDS.galleryPagerPosition(TESTIDS.pictionaryStageFrame)),
    ).not.toBeInTheDocument();
  });
});
