/** Music settings page: persistence failures and game-owned audio preview playback. */
import { captureException } from '@sentry/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Mock } from 'vitest';

import { queryClient as appQueryClient } from '@/app/queryClient';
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
vi.mock('@sentry/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sentry/react')>()),
  captureException: vi.fn(),
}));

const { musicSettingsInfo } = vi.hoisted(() => ({ musicSettingsInfo: vi.fn() }));
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  // Only the music settings info is observed; every other logger is the real one.
  const createLogger = (module: string) => {
    const logger = actual.createLogger(module);
    return module === 'MusicSettings' ? { ...logger, info: musicSettingsInfo } : logger;
  };
  return { ...actual, createLogger };
});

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

function renderPage(
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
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
    appQueryClient.clear();
    await act(async () => {
      for (const resolve of previewResolvers) resolve();
    });
  });

  it('reports a failed audio load, then logs and reloads the page from 重新加载', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const error = new Error('audio init failed');
    (useServices as Mock).mockReturnValue({ loadAudioService: () => Promise.reject(error) });
    // The app client carries the global query failure report.
    renderPage(appQueryClient);

    expect(await screen.findByRole('alert')).toHaveTextContent(/^音频加载失败$/);
    expect(captureException).toHaveBeenCalledExactlyOnceWith(error, {
      tags: { queryKey: JSON.stringify('musicSettingsAudio') },
    });
    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();
    expect(musicSettingsInfo).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '重新加载' }));

    expect(musicSettingsInfo).toHaveBeenCalledExactlyOnceWith(
      'reloading the page after the audio failed to load',
      error,
      {
        path: '/',
        errorName: 'Error',
        errorMessage: 'audio init failed',
        errorStack: error.stack,
      },
    );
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
