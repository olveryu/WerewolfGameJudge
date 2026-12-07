/** GalleryPlaybackControls contract: shared playback bar shape; command assembly stays with the game. */

import { fireEvent, render, screen } from '@testing-library/react';

import type { SubmitKey } from '@/components/keyPress';
import { keyGroupWrapper } from '@/test-utils/keyGroup';

import { GalleryPlaybackControls } from '../GalleryPlaybackControls';

const baseProps = {
  isPlaying: true,
  canTogglePlay: true,
  isFirst: false,
  advanceForm: 'icon' as const,
  advanceLabel: '下一项',
  rewindLabel: '上一项',
  playLabel: '播放',
  pauseLabel: '暂停',
  finishLabel: '全部揭晓',
};

const submitKey = (key: string, action: () => Promise<void>): SubmitKey => ({
  key,
  label: key,
  action,
});

function handlers() {
  const onRewind = vi.fn(async () => undefined);
  const onAdvance = vi.fn(async () => undefined);
  const onTogglePlay = vi.fn(async () => undefined);
  const onFinish = vi.fn(async () => undefined);
  return {
    onRewind,
    onAdvance,
    onTogglePlay,
    onFinish,
    props: {
      rewindKey: submitKey('rewind', onRewind),
      advanceKey: submitKey('advance', onAdvance),
      togglePlayKey: submitKey('toggle', onTogglePlay),
      finishKey: submitKey('finish', onFinish),
    },
  };
}

const button = (name: string) => screen.getByRole('button', { name });

describe('GalleryPlaybackControls', () => {
  it('dispatches rewind, advance, toggle and finish', () => {
    const h = handlers();
    render(<GalleryPlaybackControls {...baseProps} {...h.props} />, { wrapper: keyGroupWrapper() });
    fireEvent.click(button('上一项'));
    fireEvent.click(button('下一项'));
    // Playing state shows the pause action.
    fireEvent.click(button('暂停'));
    fireEvent.click(button('全部揭晓'));
    expect(h.onRewind).toHaveBeenCalledTimes(1);
    expect(h.onAdvance).toHaveBeenCalledTimes(1);
    expect(h.onTogglePlay).toHaveBeenCalledTimes(1);
    expect(h.onFinish).toHaveBeenCalledTimes(1);
  });

  it('shows the play action when paused and hides the toggle when autoplay is unavailable', () => {
    const h = handlers();
    const paused = render(
      <GalleryPlaybackControls {...baseProps} {...h.props} isPlaying={false} />,
      { wrapper: keyGroupWrapper() },
    );
    expect(button('播放')).toBeVisible();
    expect(screen.queryByRole('button', { name: '暂停' })).toBeNull();
    paused.unmount();
    render(<GalleryPlaybackControls {...baseProps} {...h.props} canTogglePlay={false} />, {
      wrapper: keyGroupWrapper(),
    });
    expect(screen.queryByRole('button', { name: '暂停' })).toBeNull();
    expect(screen.queryByRole('button', { name: '播放' })).toBeNull();
  });

  it('switches advance to a primary text button in primary form and forwards its test id', () => {
    const h = handlers();
    render(
      <GalleryPlaybackControls
        {...baseProps}
        {...h.props}
        advanceForm="primary"
        advanceLabel="结束揭晓"
        advanceTestId="gallery-advance"
      />,
      { wrapper: keyGroupWrapper() },
    );
    expect(screen.getByTestId('gallery-advance')).toHaveAccessibleName('结束揭晓');
    fireEvent.click(screen.getByTestId('gallery-advance'));
    expect(h.onAdvance).toHaveBeenCalledTimes(1);
  });

  it('blocks rewind on the first item; a running key is busy while the rest are held', () => {
    const h = handlers();
    const first = render(<GalleryPlaybackControls {...baseProps} {...h.props} isFirst />, {
      wrapper: keyGroupWrapper(),
    });
    expect(button('上一项')).toBeDisabled();
    first.unmount();
    render(<GalleryPlaybackControls {...baseProps} {...h.props} />, {
      wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'advance' }),
    });
    const advance = button('下一项');
    expect(advance).toHaveAttribute('aria-busy', 'true');
    expect(advance).toHaveAttribute('aria-disabled', 'true');
    expect(advance).not.toBeDisabled();
    fireEvent.click(advance);
    expect(h.onAdvance).not.toHaveBeenCalled();
    for (const name of ['上一项', '暂停', '全部揭晓']) {
      expect(button(name)).toBeDisabled();
    }
  });
});
