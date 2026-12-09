/** Music settings page: persistence failures and game-owned audio preview playback. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Mock } from 'vitest';

import { useServices } from '@/contexts/ServiceContext';
import { BGM_TRACKS } from '@/features/product/model/BgmCatalog';
import { audioSettings } from '@/features/settings/audioSettings';
import { type ClientGameAudioPreview, loadClientGameAudioPreviews } from '@/games/catalog';
import { MusicSettingsPage } from '@/routes/settings/MusicSettingsPage';
import { AudioPreviewUnavailableError } from '@/services/infra/AudioService';
import { createFakeBgm } from '@/test-utils/fakeBgm';
import { handleError } from '@/utils/errorPipeline';

vi.mock('@/contexts/ServiceContext', () => ({ useServices: vi.fn() }));
vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));
vi.mock('@/games/catalog', () => ({ loadClientGameAudioPreviews: vi.fn() }));

const audioService = {
  ...createFakeBgm(),
  setBgmVolume: vi.fn(),
  setGameAudioVolume: vi.fn(),
  createPreviewPlayback: () => audioService,
};
const previewStop = vi.fn();
let previewResolvers: Array<() => void> = [];
const previewPlay = vi.fn(
  () =>
    new Promise<void>((resolve) => {
      previewResolvers.push(resolve);
    }),
);
const werewolfPreview: ClientGameAudioPreview = {
  gameType: 'werewolf',
  label: '试听狼人杀音效',
  play: previewPlay,
  stop: previewStop,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '/', Component: MusicSettingsPage }]);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('MusicSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    audioService.stopOnItsOwn();
    previewResolvers = [];
    (useServices as Mock).mockReturnValue({ loadAudioService: async () => audioService });
    (loadClientGameAudioPreviews as Mock).mockResolvedValue([werewolfPreview]);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await act(async () => {
      for (const resolve of previewResolvers) resolve();
    });
  });

  it('reloads the page from 重新加载 when the audio service failed to load', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    (useServices as Mock).mockReturnValue({
      loadAudioService: () => Promise.reject(new Error('audio init failed')),
    });
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('音频加载失败');
    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '重新加载' }));

    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps the saved switch value and reports a persistence failure', async () => {
    const error = new Error('Storage disabled');
    vi.spyOn(audioSettings, 'setBgmEnabled').mockImplementationOnce(() => {
      throw error;
    });
    renderPage();

    const bgmSwitch = await screen.findByRole('switch', { name: '背景音乐' });
    expect(bgmSwitch).toBeChecked();
    await userEvent.click(bgmSwitch);

    expect(bgmSwitch).toBeChecked();
    expect(handleError).toHaveBeenCalledWith(
      error,
      expect.objectContaining({ label: '保存音乐设置' }),
    );
  });

  it('shows a track preview as stopped once the player stops on its own', async () => {
    renderPage();
    const firstTrack = BGM_TRACKS[0];
    if (firstTrack === undefined) throw new Error('BGM catalog is empty');

    await userEvent.click(await screen.findByRole('button', { name: `试听 ${firstTrack.label}` }));
    expect(audioService.startBgm).toHaveBeenCalledWith([firstTrack.url]);
    expect(
      screen.getByRole('button', { name: `停止试听 ${firstTrack.label}` }),
    ).toBeInTheDocument();

    act(() => audioService.stopOnItsOwn());
    expect(screen.getByRole('button', { name: `试听 ${firstTrack.label}` })).toBeInTheDocument();
  });

  it('reports unavailable BGM previews with the expected reason', async () => {
    const error = new AudioPreviewUnavailableError();
    vi.spyOn(audioService, 'startBgm').mockImplementationOnce(() => {
      throw error;
    });
    renderPage();
    const firstTrack = BGM_TRACKS[0];
    if (firstTrack === undefined) throw new Error('BGM catalog is empty');

    await userEvent.click(await screen.findByRole('button', { name: `试听 ${firstTrack.label}` }));
    expect(handleError).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        label: '试听背景音乐',
        alertMessage: error.message,
      }),
    );
  });

  it('reports unavailable game-audio previews with their reason', async () => {
    const error = new AudioPreviewUnavailableError();
    previewPlay.mockRejectedValueOnce(error);
    renderPage();

    await userEvent.click(await screen.findByText('试听狼人杀音效'));
    await waitFor(() =>
      expect(handleError).toHaveBeenCalledWith(
        error,
        expect.objectContaining({
          label: '试听游戏音效',
          alertMessage: error.message,
        }),
      ),
    );
  });

  it('plays and stops the game-owned audio preview contribution', async () => {
    renderPage();

    await userEvent.click(await screen.findByText('试听狼人杀音效'));
    expect(previewPlay).toHaveBeenCalledTimes(1);
    expect(screen.getByText('停止试听')).toBeInTheDocument();

    await userEvent.click(screen.getByText('停止试听'));
    expect(previewStop).toHaveBeenCalledTimes(1);
    expect(screen.getByText('试听狼人杀音效')).toBeInTheDocument();
  });

  it('ignores completion from a stopped invocation after the same preview restarts', async () => {
    renderPage();

    await userEvent.click(await screen.findByText('试听狼人杀音效'));
    await userEvent.click(screen.getByText('停止试听'));
    await userEvent.click(screen.getByText('试听狼人杀音效'));

    await act(async () => {
      previewResolvers[0]?.();
    });

    expect(previewPlay).toHaveBeenCalledTimes(2);
    expect(screen.getByText('停止试听')).toBeInTheDocument();
  });
});
