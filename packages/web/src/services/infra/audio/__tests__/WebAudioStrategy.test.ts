/** WebAudioStrategy Promise-settlement and bounded-retry tests. */
import type { Mock } from 'vitest';

import { WEB_AUDIO_LOAD_TIMEOUT_MS, WebAudioStrategy } from '../WebAudioStrategy';
import { getUnlockedAudioElement } from '../webAudioUnlock';

vi.mock('@/utils/logger', () => ({
  audioLog: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../webAudioUnlock', () => ({ getUnlockedAudioElement: vi.fn() }));

interface FakeAudioElement {
  currentTime: number;
  ended: boolean;
  paused: boolean;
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
    currentTime: 0,
    ended: false,
    paused: false,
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

it('plays prepared bytes on the unlocked element until the real end, then revokes them', async () => {
  const audio = createFakeAudioElement();
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const blob = new Blob(['voice']);
  const request = vi.fn(async () => ({ ok: true, blob: async () => blob }));
  vi.stubGlobal('fetch', request);
  const create = vi.fn(() => 'blob:voice');
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  try {
    const strategy = new WebAudioStrategy();
    strategy.preload(['/night.mp3', '/night.mp3']);
    await vi.advanceTimersByTimeAsync(0);
    const observer = vi.fn();
    const result = strategy.play('/night.mp3', observer);
    expect(request).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith(blob);
    expect(audio.src).toBe('blob:voice');
    expect(observer).not.toHaveBeenCalled();
    strategy.clearPreloaded();
    audio.oncanplaythrough?.();
    await Promise.resolve();
    expect(observer).toHaveBeenCalledWith({ kind: 'playbackStarted' });
    expect(revoke).not.toHaveBeenCalled();
    audio.ended = true;
    audio.onended?.();
    await result;
    expect(revoke).toHaveBeenCalledWith('blob:voice');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('rejects after the bounded deadline when loading never recovers', async () => {
  const audio = createFakeAudioElement();
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();

  const playPromise = strategy.play('/night.mp3');
  const rejection = expect(playPromise).rejects.toThrow(
    `WEB audio load timed out after ${WEB_AUDIO_LOAD_TIMEOUT_MS}ms`,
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

  const playPromise = strategy.play('/night.mp3');
  strategy.stop();

  await expect(playPromise).rejects.toMatchObject({ name: 'AbortError' });
  expect(audio.removeAttribute).toHaveBeenCalledWith('src');
});

it('settles the previous load when a new playback starts', async () => {
  const audio = createFakeAudioElement();
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();

  const firstPlay = strategy.play('/first.mp3');
  const secondPlay = strategy.play('/second.mp3');

  await expect(firstPlay).rejects.toMatchObject({ name: 'AbortError' });
  expect(audio.src).toBe('/second.mp3');

  audio.oncanplaythrough?.();
  await Promise.resolve();
  audio.ended = true;
  audio.onended?.();

  await expect(secondPlay).resolves.toBeUndefined();
  expect(audio.play).toHaveBeenCalledTimes(1);
});

it('fails the paused playback when resume() play() rejects instead of hanging', async () => {
  const audio = createFakeAudioElement();
  audio.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();

  const playPromise = strategy.play('/night.mp3');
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

  await expect(strategy.play('/night.mp3')).rejects.toMatchObject({
    message: 'WEB play() rejected',
    cause: blocked,
  });
});

it('rejects stopped playback instead of reporting a completed clip', async () => {
  const audio = createFakeAudioElement();
  audio.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();
  const playback = strategy.play('/night.mp3');
  await vi.advanceTimersByTimeAsync(0);
  strategy.stop();
  await expect(playback).rejects.toMatchObject({ name: 'AbortError' });
});

it.each(['starting', 'playing'])(
  'rejects a silent %s stall and ignores late events',
  async (stage) => {
    const audio = createFakeAudioElement();
    audio.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
    mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
    const strategy = new WebAudioStrategy();
    const observe = vi.fn();
    if (stage === 'starting') audio.play.mockReturnValueOnce(new Promise(() => {}));
    const playback = strategy.play('/night.mp3', observe);
    const ended = audio.onended;
    await vi.advanceTimersByTimeAsync(1000);
    audio.paused = true;
    const rejected = expect(playback).rejects.toThrow('made no progress');
    await vi.advanceTimersByTimeAsync(9000);
    await rejected;
    expect(observe).toHaveBeenLastCalledWith({
      kind: 'stalled',
      stage,
      durationMs: 10000,
      positionMs: 0,
      readyState: 4,
      paused: true,
    });
    expect(audio.removeAttribute).toHaveBeenCalledWith('src');
    const next = strategy.play('/next.mp3');
    audio.ended = true;
    ended?.();
    expect(audio.onended).not.toBeNull();
    audio.onended?.();
    await next;
    expect(vi.getTimerCount()).toBe(0);
  },
);

it('ignores a superseded start rejection but detects a missing ended event after resume', async () => {
  const audio = createFakeAudioElement();
  audio.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();
  audio.play.mockRejectedValueOnce(new DOMException('paused', 'AbortError'));
  const playback = strategy.play('/night.mp3');
  strategy.pause();
  strategy.resume();
  audio.currentTime = 1;
  audio.ended = true;
  const rejected = expect(playback).rejects.toThrow('playing made no progress');
  await vi.advanceTimersByTimeAsync(11000);
  await rejected;
});

it('suspends loading and playback while hidden and does not cap a progressing clip', async () => {
  const audio = createFakeAudioElement();
  mockGetUnlockedAudioElement.mockReturnValue(audio as unknown as HTMLAudioElement);
  const strategy = new WebAudioStrategy();
  const playback = strategy.play('/night.mp3');
  strategy.pause();
  await vi.advanceTimersByTimeAsync(60000);
  audio.oncanplaythrough?.();
  expect(audio.play).not.toHaveBeenCalled();
  audio.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
  strategy.resume();
  for (let n = 1; n <= 5; n++) {
    audio.currentTime = n * 8;
    await vi.advanceTimersByTimeAsync(8000);
  }
  strategy.pause();
  await vi.advanceTimersByTimeAsync(60000);
  strategy.resume();
  expect(audio.play).toHaveBeenCalledTimes(2);
  audio.ended = true;
  audio.onended?.();
  await expect(playback).resolves.toBeUndefined();
});
