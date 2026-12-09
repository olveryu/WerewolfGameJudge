/** WebAudioStrategy Promise-settlement and bounded-retry tests. */
import type { Mock } from 'vitest';

import { WEB_AUDIO_LOAD_TIMEOUT_MS, WebAudioStrategy } from '../WebAudioStrategy';
import { getUnlockedAudioElement } from '../webAudioUnlock';

vi.mock('@/utils/logger', () => ({
  audioLog: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../webAudioUnlock', () => ({ getUnlockedAudioElement: vi.fn() }));

interface FakeAudioElement {
  readyState: number;
  src: string;
  error: MediaError | null;
  oncanplaythrough: (() => void) | null;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  load: Mock<() => void>;
  pause: Mock<() => void>;
  play: Mock<() => Promise<void>>;
  removeAttribute: Mock<(name: string) => void>;
}

function createFakeAudioElement(): FakeAudioElement {
  return {
    readyState: 0,
    src: '',
    error: null,
    oncanplaythrough: null,
    onended: null,
    onerror: null,
    load: vi.fn(),
    pause: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
    removeAttribute: vi.fn(),
  };
}

const mockGetUnlockedAudioElement = vi.mocked(getUnlockedAudioElement);

beforeEach(() => {
  vi.useFakeTimers();
  mockGetUnlockedAudioElement.mockReset();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

it('rejects after the bounded deadline when loading never recovers', async () => {
  const audio = createFakeAudioElement();
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();

  const playPromise = strategy.play('/night.mp3', 'night');
  const rejection = expect(playPromise).rejects.toThrow(
    `WEB audio load timed out after ${WEB_AUDIO_LOAD_TIMEOUT_MS}ms: night`,
  );
  audio.onerror?.();
  await vi.advanceTimersByTimeAsync(WEB_AUDIO_LOAD_TIMEOUT_MS);

  await rejection;
  const loadCallsAfterTimeout = audio.load.mock.calls.length;
  await vi.advanceTimersByTimeAsync(WEB_AUDIO_LOAD_TIMEOUT_MS);

  expect(audio.load).toHaveBeenCalledTimes(loadCallsAfterTimeout);
  expect(audio.removeAttribute).toHaveBeenCalledWith('src');
});

it('rejects cancelled loading instead of reporting a completed clip', async () => {
  const audio = createFakeAudioElement();
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();

  const playPromise = strategy.play('/night.mp3', 'night');
  strategy.stop();

  await expect(playPromise).rejects.toMatchObject({ name: 'AbortError' });
  expect(audio.removeAttribute).toHaveBeenCalledWith('src');
});

it('settles the previous load when a new playback starts', async () => {
  const audio = createFakeAudioElement();
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();

  const firstPlay = strategy.play('/first.mp3', 'first');
  const secondPlay = strategy.play('/second.mp3', 'second');

  await expect(firstPlay).rejects.toMatchObject({ name: 'AbortError' });
  expect(audio.src).toBe('/second.mp3');

  audio.oncanplaythrough?.();
  await Promise.resolve();
  audio.onended?.();

  await expect(secondPlay).resolves.toBeUndefined();
  expect(audio.play).toHaveBeenCalledTimes(1);
});

it('fails the paused playback when resume() play() rejects instead of hanging', async () => {
  const audio = createFakeAudioElement();
  audio.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();

  const playPromise = strategy.play('/night.mp3', 'night');
  await vi.advanceTimersByTimeAsync(0);
  expect(audio.play).toHaveBeenCalledTimes(1);
  strategy.pause();
  const blocked = new Error('autoplay blocked');
  audio.play.mockRejectedValueOnce(blocked);
  strategy.resume();

  await expect(playPromise).rejects.toMatchObject({
    message: 'WEB resume play() rejected',
    cause: blocked,
  });
});

it('rejects when the gesture-authorized element cannot start playback', async () => {
  const audio = createFakeAudioElement();
  audio.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
  const blocked = new Error('autoplay blocked');
  audio.play.mockRejectedValue(blocked);
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();

  await expect(strategy.play('/night.mp3', 'night')).rejects.toMatchObject({
    message: 'WEB play() rejected',
    cause: blocked,
  });
});

it('rejects stopped playback instead of reporting a completed clip', async () => {
  const audio = createFakeAudioElement();
  audio.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();
  const playback = strategy.play('/night.mp3', 'night');
  await vi.advanceTimersByTimeAsync(0);
  strategy.stop();
  await expect(playback).rejects.toMatchObject({ name: 'AbortError' });
});
