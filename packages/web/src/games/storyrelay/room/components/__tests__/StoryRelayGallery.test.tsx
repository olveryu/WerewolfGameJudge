/**
 * Story Relay gallery renders through the shared album shell: the heading,
 * the bottom-follow text flow, the unified playback copy, and the ended
 * pager + share — driven by a real engine session to the gallery phase.
 */

import type { StoryRelayState } from '@game-judge/game-engine/games/storyrelay/public';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { KeyGroupProvider } from '@/components/keyGroup';
import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight, type SubmitKey } from '@/components/keyPress';
import { confirmAction } from '@/features/room/confirm';
import { keyGroupWrapper, testKeyGroup } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

import { STORY_RELAY_ACTION_KEYS } from '../../storyRelayActionKeys';
import { StoryRelayGallery } from '../StoryRelayGallery';
import { createStoryRelayDriver } from './storyRelayStageFixtures';

vi.mock('@/features/room/confirm', () => ({ confirmAction: vi.fn() }));

const RETRY_KEY: SubmitKey = {
  key: STORY_RELAY_ACTION_KEYS.retrySettle,
  label: '重试推进',
  action: vi.fn(async () => undefined),
};

/** Four humans play four turns; the state lands in the gallery phase. */
function playToGallery() {
  const driver = createStoryRelayDriver({
    writingDurationSeconds: null,
    transitionDurationSeconds: 0,
    galleryItemDurationSeconds: 5,
  });
  driver.beginWithHumans();
  for (let stepIndex = 0; stepIndex < 4; stepIndex += 1) driver.playStep(stepIndex);
  const state = driver.read();
  if (state.phase !== 'gallery') throw new Error(`expected gallery, got ${state.phase}`);
  return driver;
}

function galleryState(): StoryRelayState {
  return playToGallery().read();
}

function endedState(): StoryRelayState {
  const driver = playToGallery();
  driver.asSeat(
    { type: 'storyrelay.gallery.finish', phaseRevision: driver.read().phaseRevision },
    0,
  );
  const ended = driver.read();
  if (ended.phase !== 'ended') throw new Error(`expected ended, got ${ended.phase}`);
  return ended;
}

const renderGallery = (state: StoryRelayState, isHost: boolean, remainingSeconds: number | null) =>
  render(
    <StoryRelayGallery
      state={state}
      isHost={isHost}
      submit={vi.fn(async () => true)}
      openReview={vi.fn()}
      remainingSeconds={remainingSeconds}
      isOverdue={false}
      retryKey={RETRY_KEY}
    />,
    { wrapper: keyGroupWrapper() },
  );

describe('StoryRelayGallery', () => {
  it('shows the first revealed segment under the shared heading with the countdown', () => {
    renderGallery(galleryState(), true, 82);
    expect(screen.queryByText('故事揭晓')).not.toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.galleryAlbumEyebrow)).toHaveTextContent('第 1 / 4 篇');
    expect(screen.getByRole('heading', { name: /^玩家\d开头的故事$/ })).toBeInTheDocument();
    expect(screen.getByText('1:22')).toBeInTheDocument();
    expect(screen.getByText('第1棒')).toBeInTheDocument();
  });

  it('draws the revealed segment as the current relay entry', () => {
    renderGallery(galleryState(), true, 82);
    const entries = screen.getAllByTestId(TESTIDS.storyRelayGalleryEntry);
    expect(entries[0]).toHaveAttribute('data-current', 'true');
    expect(entries[0]).toHaveTextContent(/^第 1 \/ 4 棒，玩家\d/);
    expect(entries[0]?.querySelector('.gallery-relay-entry-dot')).toHaveTextContent('1');
  });

  it('uses the unified playback copy for the host', () => {
    renderGallery(galleryState(), true, 82);
    expect(screen.getByRole('button', { name: '上一项' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一项' })).toBeInTheDocument();
    expect(screen.getByText('暂停')).toBeInTheDocument();
    expect(screen.getByText('全部揭晓')).toBeInTheDocument();
    expect(screen.queryByLabelText('上一段')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('下一段')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('继续回放')).not.toBeInTheDocument();
  });

  it('tells non-host players everyone is watching the same story', () => {
    renderGallery(galleryState(), false, 82);
    expect(screen.getByText('全员正在观看同一篇故事')).toBeInTheDocument();
  });

  it('offers the pager and share once the gallery ends', () => {
    renderGallery(endedState(), true, null);
    expect(screen.getByRole('button', { name: '上一篇故事' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一篇故事' })).toBeInTheDocument();
    expect(screen.getByText('分享本篇故事')).toBeInTheDocument();
    expect(screen.queryByText('不限时')).not.toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.roomStageTimer)).not.toBeInTheDocument();
    expect(
      screen.queryByTestId(TESTIDS.galleryPagerPosition(TESTIDS.storyRelayGallery)),
    ).not.toBeInTheDocument();
    expect(screen.getAllByTestId(TESTIDS.storyRelayGalleryEntry)[0]).not.toHaveAttribute(
      'data-current',
    );
  });

  it('runs 全部揭晓 on its own key after the confirmation and holds the other keys', async () => {
    const state = galleryState();
    const submit = vi.fn(async () => true);
    // The room's group, at the flight the room is in.
    const gallery = (flight: KeyGroupFlight) => (
      <KeyGroupProvider group={testKeyGroup(flight)}>
        <StoryRelayGallery
          state={state}
          isHost
          submit={submit}
          openReview={vi.fn()}
          remainingSeconds={82}
          isOverdue={false}
          retryKey={RETRY_KEY}
        />
      </KeyGroupProvider>
    );
    const { rerender } = render(gallery(IDLE_KEY_GROUP_FLIGHT));

    await userEvent.click(screen.getByRole('button', { name: '全部揭晓' }));
    expect(submit).not.toHaveBeenCalled();
    const confirmation = vi.mocked(confirmAction).mock.calls[0]?.[0];
    if (confirmation === undefined) throw new Error('全部揭晓 asked no confirmation');
    act(() => confirmation.onConfirm());
    expect(submit).toHaveBeenCalledWith(
      '控制故事回放',
      expect.objectContaining({ type: 'storyrelay.gallery.finish' }),
      { actionKey: STORY_RELAY_ACTION_KEYS.galleryFinish },
    );

    rerender(gallery({ inFlight: true, pendingKey: STORY_RELAY_ACTION_KEYS.galleryFinish }));
    const finish = screen.getByRole('button', { name: '全部揭晓' });
    expect(finish).toHaveAttribute('aria-busy', 'true');
    expect(finish).toHaveAttribute('aria-disabled', 'true');
    expect(finish).toBeEnabled();
    expect(screen.getByRole('button', { name: '下一项' })).toBeDisabled();

    // A failed finish is presented by the room submission; the group is free again.
    rerender(gallery(IDLE_KEY_GROUP_FLIGHT));
    expect(screen.getByRole('button', { name: '全部揭晓' })).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button', { name: '下一项' })).toBeEnabled();
  });
});
