import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode, StrictMode } from 'react';

import { decodedImage, prepareImages } from '@/platform/assets/preload';
import type { ResponsiveImage } from '@/utils/corsImage';
import { assetLog } from '@/utils/logger';

import { useWarmImages } from '../useWarmImages';

describe('useWarmImages', () => {
  const images: HTMLImageElement[] = [];

  beforeEach(() => {
    images.length = 0;
    vi.clearAllMocks();
    vi.spyOn(assetLog, 'warn').mockImplementation(() => {});
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(function (
      this: HTMLImageElement,
    ) {
      images.push(this);
      return Promise.resolve();
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mount(urls: readonly (string | ResponsiveImage)[]) {
    return renderHook(({ urls }) => useWarmImages(urls, 'test room'), {
      initialProps: { urls },
    });
  }

  it('fetches and decodes each candidate at low priority before any card opens', () => {
    mount(['/wolf.webp', '/seer.webp', '/wolf.webp']);
    expect(images.map((image) => image.getAttribute('src'))).toEqual(['/wolf.webp', '/seer.webp']);
    expect(images.every((image) => image.fetchPriority === 'low')).toBe(true);
  });

  it('warms a responsive image with the srcset and sizes the page shows it with', () => {
    const art = {
      src: '/main-640.webp',
      srcSet: '/main-640.webp 640w, /main-1088.webp 1088w',
      sizes: 'calc(100vw - 126px)',
    };
    mount([art, art]);
    expect(images).toHaveLength(1);
    expect(images[0]?.getAttribute('srcset')).toBe(art.srcSet);
    expect(images[0]?.getAttribute('sizes')).toBe(art.sizes);
    expect(images[0]?.getAttribute('src')).toBe(art.src);
  });

  it('preloads in CORS mode, the mode every load of the same art uses', () => {
    mount(['/wolf.webp']);
    expect(images.map((image) => image.crossOrigin)).toEqual(['anonymous']);
  });

  it('warms non-portrait room art through the same mechanism', () => {
    mount(['/wolf.webp', '/approve.webp']);
    expect(images.map((image) => image.getAttribute('src'))).toEqual([
      '/wolf.webp',
      '/approve.webp',
    ]);
    expect(images.every((image) => image.fetchPriority === 'low')).toBe(true);
  });

  it('deduplicates snapshot updates and fetches new candidates when the public board changes', () => {
    const { rerender } = mount(['/wolf.webp', '/seer.webp']);
    rerender({ urls: ['/seer.webp', '/wolf.webp'] });
    expect(images).toHaveLength(2);
    rerender({ urls: ['/wolf.webp', '/witch.webp'] });
    expect(images.map((image) => image.getAttribute('src'))).toEqual([
      '/wolf.webp',
      '/seer.webp',
      '/witch.webp',
    ]);
  });

  it('does not request anything when the game has no portrait candidates', () => {
    mount([]);
    expect(images).toHaveLength(0);
  });

  it('does not repeat requests when StrictMode replays the effect', () => {
    renderHook(() => useWarmImages(['/wolf.webp'], 'test room'), {
      wrapper: ({ children }: { children: ReactNode }) => createElement(StrictMode, null, children),
    });
    expect(HTMLImageElement.prototype.decode).toHaveBeenCalledTimes(1);
  });

  it('hands decoded images between pages and releases the last owner', async () => {
    const first = mount(['/board.webp']);
    first.unmount();
    const room = mount(['/board.webp']);
    await waitFor(() => expect(decodedImage('/board.webp')).toBe(images[0]));
    expect(images).toHaveLength(1);
    room.unmount();
    await Promise.resolve();
    expect(decodedImage('/board.webp')).toBeUndefined();
  });

  it('promotes queued room art ahead of speculation and drops abandoned work', async () => {
    const finish: (() => void)[] = [];
    const started: string[] = [];
    vi.mocked(HTMLImageElement.prototype.decode).mockImplementation(function (
      this: HTMLImageElement,
    ) {
      started.push(this.getAttribute('src') ?? '');
      return new Promise<void>((resolve) => finish.push(resolve));
    });
    const shelves = prepareImages(['1', '2', '3', '4', '5', '6', '7'], 'shelves', 'later');
    expect(started).toEqual(['1', '2', '3', '4']);
    const room = prepareImages(['6', '5'], 'room', 'current');
    expect(started.at(-1)).toBe('5');
    shelves.release();
    finish[0]?.();
    await waitFor(() => expect(started.at(-1)).toBe('6'));
    finish.forEach((done) => done());
    await room.ready();
    expect(started).not.toContain('7');
    room.release();
  });

  it('retries failed images on reconnect without discarding successful ones', async () => {
    vi.mocked(HTMLImageElement.prototype.decode).mockRejectedValueOnce(new Error('offline'));
    mount(['/failed.webp', '/ready.webp']);
    await waitFor(() => expect(assetLog.warn).toHaveBeenCalledOnce());
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(decodedImage('/failed.webp')).toBeDefined());
    expect(images.map((image) => image.getAttribute('src'))).toEqual([
      '/ready.webp',
      '/failed.webp',
    ]);
  });

  it('frees all slots when the previous scene’s cancelled decodes never settle', async () => {
    const decode = vi.mocked(HTMLImageElement.prototype.decode);
    decode.mockReturnValue(new Promise(() => {}));
    const abandoned = prepareImages(['a', 'b', 'c', 'd', 'e'], 'previous', 'current');
    expect(decode).toHaveBeenCalledTimes(5);
    abandoned.release();
    decode.mockResolvedValue(undefined);
    const active = prepareImages(['opening'], 'room', 'current');
    await active.ready();
    expect(decodedImage('opening')).toBeDefined();
    active.release();
  });

  it('does not suspend the caller while decoding is pending', () => {
    vi.mocked(HTMLImageElement.prototype.decode).mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => {
      useWarmImages(['/wolf.webp'], 'test room');
      return 'room ready';
    });
    expect(result.current).toBe('room ready');
  });

  it('logs a failed warm-up without blocking the caller or retrying every snapshot', async () => {
    const error = new Error('portrait decode failed');
    vi.mocked(HTMLImageElement.prototype.decode).mockRejectedValue(error);
    const { rerender } = mount(['/wolf.webp']);
    await waitFor(() => {
      expect(assetLog.warn).toHaveBeenCalledWith(
        'Image warm-up failed',
        { url: '/wolf.webp', reason: 'test room' },
        error,
      );
    });
    rerender({ urls: ['/wolf.webp'] });
    expect(HTMLImageElement.prototype.decode).toHaveBeenCalledTimes(1);
  });

  it('continues preparing other candidates if one fails', async () => {
    vi.mocked(HTMLImageElement.prototype.decode).mockRejectedValueOnce(new Error('offline'));
    mount(['/wolf.webp', '/seer.webp']);
    await waitFor(() => expect(assetLog.warn).toHaveBeenCalledTimes(1));
    expect(HTMLImageElement.prototype.decode).toHaveBeenCalledTimes(2);
    expect(images[0]?.getAttribute('src')).toBe('/seer.webp');
  });

  it('retries in a new mount after a failed warm-up', async () => {
    vi.mocked(HTMLImageElement.prototype.decode).mockRejectedValueOnce(new Error('offline'));
    const first = mount(['/wolf.webp']);
    await waitFor(() => expect(assetLog.warn).toHaveBeenCalledTimes(1));
    first.unmount();
    mount(['/wolf.webp']);
    expect(HTMLImageElement.prototype.decode).toHaveBeenCalledTimes(2);
  });
});
