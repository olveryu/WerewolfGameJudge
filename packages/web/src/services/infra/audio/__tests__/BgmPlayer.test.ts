/**
 * Locks the web BGM path: AudioContext wiring, element reuse across tracks, and the WeChat
 * ArkWeb `timeupdate` fallback, with fakes. Whether WebKit actually routes audio and whether
 * `interrupted` recovery is audible needs a real device.
 */
import type { Mock } from 'vitest';

import { BGM_TRACKS, BGM_VOLUME, resolveBgmTrackUrls } from '@/features/product/model/BgmCatalog';
import { handleError } from '@/utils/errorPipeline';
import { audioLog } from '@/utils/logger';

import { ensureAudioContextRunning, getAudioContext } from '../AudioContextOwner';
import { BgmPlayer } from '../BgmPlayer';
import { getUnlockedBgmElement } from '../webAudioUnlock';

vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));
vi.mock('@/utils/logger', () => ({
  audioLog: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../AudioContextOwner', () => ({
  getAudioContext: vi.fn(),
  ensureAudioContextRunning: vi.fn(),
}));
vi.mock('../webAudioUnlock', () => ({ getUnlockedBgmElement: vi.fn() }));

interface FakeGain {
  gain: { value: number };
  connect: Mock;
}

function makeFakeContext() {
  const gain: FakeGain = { gain: { value: -1 }, connect: vi.fn() };
  return {
    state: 'running',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    destination: {},
    createGain: vi.fn(() => gain),
    createMediaElementSource: vi.fn((_audio: unknown) => ({ connect: vi.fn() })),
    close: vi.fn(),
    gainNode: gain,
  };
}

function makeFakeElement() {
  const listeners: Record<string, Array<() => void>> = {};
  return {
    src: '',
    canPlayType: vi.fn<(type: string) => CanPlayTypeResult>(() => 'probably'),
    loop: false,
    currentTime: 0,
    paused: false,
    readyState: 4,
    duration: 100,
    play: vi.fn(() => Promise.resolve()),
    pause: vi.fn(),
    load: vi.fn(),
    removeAttribute: vi.fn(),
    addEventListener: vi.fn((event: string, handler: () => void) => {
      (listeners[event] ??= []).push(handler);
    }),
    removeEventListener: vi.fn((event: string, handler: () => void) => {
      listeners[event] = (listeners[event] ?? []).filter((h) => h !== handler);
    }),
    emit: (event: string) => {
      for (const handler of listeners[event] ?? []) handler();
    },
  };
}

let ctx: ReturnType<typeof makeFakeContext>;
let element: ReturnType<typeof makeFakeElement>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  ctx = makeFakeContext();
  element = makeFakeElement();
  vi.mocked(getAudioContext).mockReturnValue(ctx as unknown as AudioContext);
  vi.mocked(ensureAudioContextRunning).mockResolvedValue(true);
  vi.mocked(getUnlockedBgmElement).mockReturnValue(element as unknown as HTMLAudioElement);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('start()', () => {
  it('distinguishes a resolved play from progress and reports one stall until recovery', async () => {
    const player = new BgmPlayer();
    const observe = vi.fn();
    player.setVolume(0.35);
    player.start(resolveBgmTrackUrls('gustave'), observe);
    await vi.advanceTimersByTimeAsync(0);
    expect(observe).toHaveBeenLastCalledWith(
      expect.objectContaining({ bgmStage: 'started', bgmTrack: 'gustave', volumePercent: 35 }),
    );
    ctx.state = 'interrupted';
    element.currentTime = 2;
    await vi.advanceTimersByTimeAsync(15000);
    expect(observe).toHaveBeenCalledTimes(3);
    expect(observe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bgmStage: 'stalled',
        audioContextState: 'interrupted',
        positionMs: 2000,
        mediaPaused: false,
      }),
    );
    ctx.state = 'running';
    element.currentTime = 3;
    await vi.advanceTimersByTimeAsync(5000);
    expect(observe).toHaveBeenLastCalledWith(expect.objectContaining({ bgmStage: 'recovered' }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(observe).toHaveBeenLastCalledWith(
      expect.objectContaining({ bgmStage: 'stalled', audioContextState: 'running' }),
    );
    player.pause();
    await vi.advanceTimersByTimeAsync(10000);
    expect(observe).toHaveBeenLastCalledWith(expect.objectContaining({ bgmStage: 'paused' }));
    player.resume();
    player.stop();
    await vi.advanceTimersByTimeAsync(10000);
    expect(observe).toHaveBeenLastCalledWith(expect.objectContaining({ bgmStage: 'stopped' }));
    expect(ctx.removeEventListener).toHaveBeenCalledTimes(2);
    expect(element.play).toHaveBeenCalledTimes(2);
  });
  it('uses the prepared shuffle and only downloads the supported encoding of two tracks', async () => {
    const tracks = resolveBgmTrackUrls('random');
    element.canPlayType.mockReturnValue('');
    const request = vi.fn(async (_url: string) => ({
      ok: true,
      blob: async () => new Blob(['audio']),
    }));
    vi.stubGlobal('fetch', request);
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = vi.fn(() => 'blob:music');
        static revokeObjectURL = vi.fn();
      },
    );
    const bgm = new BgmPlayer();
    const release = bgm.prepare(tracks);
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(request).toHaveBeenCalledTimes(2);
      expect(request.mock.calls.every(([url]) => url.endsWith('.mp3'))).toBe(true);
      expect(element.play).not.toHaveBeenCalled();
      bgm.start(tracks);
      expect(element.src).toBe('blob:music');
      expect(bgm.isPlaying()).toBe(false);
      await Promise.resolve();
      expect(bgm.isPlaying()).toBe(true);
      element.emit('ended');
      await vi.advanceTimersByTimeAsync(2000);
      expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
      expect(request).toHaveBeenCalledTimes(3);
    } finally {
      bgm.stop();
      release();
      await Promise.resolve();
      vi.unstubAllGlobals();
    }
  });
  it('fails fast (logs error, does not play) when no shared AudioContext exists', () => {
    vi.mocked(getAudioContext).mockReturnValue(null);
    const bgm = new BgmPlayer();

    bgm.start(['track-a']);

    expect(audioLog.error).toHaveBeenCalled();
    expect(element.play).not.toHaveBeenCalled();
    expect(ctx.createMediaElementSource).not.toHaveBeenCalled();
  });

  it('throws when started without tracks', () => {
    expect(() => new BgmPlayer().start([])).toThrow('[FAIL-FAST]');
  });

  it('wires GainNode + MediaElementSource and plays on first track', () => {
    const bgm = new BgmPlayer();

    bgm.start(['track-a']);

    expect(ctx.createGain).toHaveBeenCalledTimes(1);
    expect(ctx.gainNode.connect).toHaveBeenCalledWith(ctx.destination);
    expect(ctx.createMediaElementSource).toHaveBeenCalledExactlyOnceWith(element);
    expect(ctx.gainNode.gain.value).toBe(BGM_VOLUME);
    expect(element.src).toBe('track-a');
    expect(element.loop).toBe(true);
    expect(element.play).toHaveBeenCalledTimes(1);
    expect(ensureAudioContextRunning).toHaveBeenCalled();
  });

  it('applies volume changes to the live GainNode', () => {
    const bgm = new BgmPlayer();
    bgm.start(['track-a']);

    bgm.setVolume(2);

    expect(ctx.gainNode.gain.value).toBe(1);
  });
});

describe('track reuse (playlist)', () => {
  it('reuses the element across tracks instead of re-binding createMediaElementSource', () => {
    const bgm = new BgmPlayer();
    bgm.start(['track-a', 'track-b']);

    expect(ctx.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(element.play).toHaveBeenCalledTimes(1);

    element.emit('ended');
    vi.advanceTimersByTime(2000);

    // A re-bind would throw InvalidStateError; the second track swaps src instead.
    expect(ctx.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(element.play).toHaveBeenCalledTimes(2);
  });
});

describe('resume()', () => {
  it('ensures the context is running and replays the element', () => {
    const bgm = new BgmPlayer();
    bgm.start(['track-a']);
    vi.mocked(ensureAudioContextRunning).mockClear();
    element.play.mockClear();

    bgm.resume();

    expect(ensureAudioContextRunning).toHaveBeenCalledTimes(1);
    expect(element.play).toHaveBeenCalledTimes(1);
  });

  it('keeps music enabled when pausing interrupts a pending play request', async () => {
    let rejectPlay: (error: Error) => void = () => undefined;
    element.play.mockReturnValueOnce(
      new Promise<void>((_resolve, reject) => {
        rejectPlay = reject;
      }),
    );
    const bgm = new BgmPlayer();
    bgm.start(['track-a']);

    bgm.pause();
    rejectPlay(new DOMException('Playback was interrupted', 'AbortError'));
    await Promise.resolve();
    expect(bgm.isPlaying()).toBe(false);
    expect(bgm.isActive()).toBe(true);
    expect(audioLog.info).toHaveBeenCalledWith(
      'BGM play request interrupted by a newer operation',
      expect.objectContaining({ attempt: 'track', trackIndex: 0, track: 'track-a' }),
      expect.objectContaining({ name: 'AbortError' }),
    );

    bgm.resume();
    expect(element.play).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    expect(bgm.isPlaying()).toBe(true);
  });

  it('ignores a previous play failure after a newer resume attempt', async () => {
    let rejectPlay: (error: Error) => void = () => undefined;
    element.play.mockReturnValueOnce(
      new Promise<void>((_resolve, reject) => {
        rejectPlay = reject;
      }),
    );
    const bgm = new BgmPlayer();
    bgm.start(['track-a']);
    bgm.resume();

    rejectPlay(new Error('AbortError'));
    await Promise.resolve();

    expect(bgm.isPlaying()).toBe(true);
    expect(audioLog.warn).toHaveBeenCalledWith(
      'Superseded BGM play request failed',
      expect.objectContaining({ attempt: 'track' }),
      expect.objectContaining({ message: 'AbortError' }),
    );
  });
});

describe('stop()', () => {
  it('does not close the shared AudioContext (singleton must survive)', () => {
    const bgm = new BgmPlayer();
    bgm.start(['track-a']);

    bgm.stop();

    expect(ctx.close).not.toHaveBeenCalled();
    expect(element.pause).toHaveBeenCalled();
    expect(element.removeAttribute).toHaveBeenCalledWith('src');
  });

  it('cancels the pending next track of a playlist', () => {
    const bgm = new BgmPlayer();
    bgm.start(['track-a', 'track-b']);
    element.emit('ended');

    bgm.stop();
    vi.advanceTimersByTime(2000);

    expect(element.play).toHaveBeenCalledTimes(1);
  });
});

it('uses only the selected song in the format supported by the unlocked element', () => {
  const bgm = new BgmPlayer();
  const urls = resolveBgmTrackUrls('gustave');
  bgm.start(urls);
  expect(element.src).toBe(urls[0]);
  bgm.stop();
  element.canPlayType.mockImplementation((type) => (type === 'audio/mpeg' ? 'probably' : ''));
  bgm.start(urls);
  expect(element.src).toBe(BGM_TRACKS.find((track) => track.id === 'gustave')?.mp3Url);
  expect(element.src).toMatch(/gustave\.mp3/);
  expect(element.loop).toBe(true);
  expect(element.play).toHaveBeenCalledTimes(2);
});

describe('isPlaying() / subscribe()', () => {
  it.each([
    ['NotAllowedError', '浏览器阻止'],
    ['NetworkError', '检查网络'],
    ['NotSupportedError', '解码'],
  ])('explains %s without retrying a different song', async (name, message) => {
    element.play.mockRejectedValueOnce(new DOMException('Playback failed', name));
    const bgm = new BgmPlayer();
    bgm.start(resolveBgmTrackUrls('random'));
    await vi.waitFor(() =>
      expect(vi.mocked(handleError).mock.lastCall?.[1].alertMessage).toContain(message),
    );
    expect(element.play).toHaveBeenCalledTimes(1);
    expect(bgm.isPlaying()).toBe(false);
  });

  it('never reports playing when the current track play() rejects', async () => {
    element.play.mockReturnValueOnce(
      Promise.reject(new DOMException('Playback was blocked', 'NotAllowedError')),
    );
    const bgm = new BgmPlayer();
    const listener = vi.fn();
    bgm.subscribe(listener);

    bgm.start(['track-a']);
    expect(bgm.isPlaying()).toBe(false);
    await vi.waitFor(() => expect(bgm.isActive()).toBe(false));

    expect(listener).not.toHaveBeenCalled();
    expect(element.removeAttribute).toHaveBeenCalledWith('src');
    expect(audioLog.warn).toHaveBeenCalledWith(
      'BGM play request failed; stopping',
      expect.objectContaining({ attempt: 'track' }),
      expect.objectContaining({ name: 'NotAllowedError', message: 'Playback was blocked' }),
    );
    expect(handleError).toHaveBeenCalledWith(
      expect.any(DOMException),
      expect.objectContaining({ label: '背景音乐播放', feedback: 'toast' }),
    );
  });

  it('treats only a NotAllowedError rejection as an expected playback failure', async () => {
    element.play.mockReturnValueOnce(
      Promise.reject(new DOMException('Playback was blocked', 'NotAllowedError')),
    );
    const bgm = new BgmPlayer();
    bgm.start(['track-a']);
    await vi.waitFor(() => expect(handleError).toHaveBeenCalledTimes(1));

    const call = vi.mocked(handleError).mock.lastCall;
    if (call === undefined) throw new Error('handleError was not called');
    const { isExpected } = call[1];
    if (isExpected === undefined) throw new Error('handleError was called without isExpected');
    expect(isExpected(new DOMException('Playback was blocked', 'NotAllowedError'))).toBe(true);
    expect(isExpected(new DOMException('No supported source', 'NotSupportedError'))).toBe(false);
    expect(isExpected({ name: 'NotAllowedError' })).toBe(false);
  });

  it('ignores a rejection from a track that was already replaced', async () => {
    let rejectFirst: (error: Error) => void = () => undefined;
    element.play.mockReturnValueOnce(
      new Promise<void>((_resolve, reject) => {
        rejectFirst = reject;
      }),
    );
    const bgm = new BgmPlayer();
    bgm.start(['track-a', 'track-b']);
    element.emit('ended');
    vi.advanceTimersByTime(2000);

    rejectFirst(new Error('AbortError'));
    await Promise.resolve();

    expect(bgm.isPlaying()).toBe(true);
    expect(element.play).toHaveBeenCalledTimes(2);
  });

  it('notifies once per change and stops notifying after unsubscribe', async () => {
    const bgm = new BgmPlayer();
    const listener = vi.fn();
    const unsubscribe = bgm.subscribe(listener);

    bgm.start(['track-a']);
    bgm.start(['track-a']);
    await Promise.resolve();
    unsubscribe();
    bgm.stop();

    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('WeChat ArkWeb timeupdate fallback', () => {
  it('re-arms the loop fallback once the track wraps back to the start', () => {
    const bgm = new BgmPlayer();
    bgm.start(['track-a']);

    element.currentTime = element.duration - 0.1;
    element.emit('timeupdate');
    element.emit('timeupdate');
    expect(element.play).toHaveBeenCalledTimes(2);

    element.currentTime = 1;
    element.emit('timeupdate');
    element.currentTime = element.duration - 0.1;
    element.emit('timeupdate');
    expect(element.play).toHaveBeenCalledTimes(3);
  });
  it('loops a single track by seeking to 0 and replaying when `ended` is swallowed', () => {
    const bgm = new BgmPlayer();
    bgm.start(['track-a']);

    element.currentTime = element.duration - 0.1;
    element.emit('timeupdate');

    expect(element.currentTime).toBe(0);
    expect(element.play).toHaveBeenCalledTimes(2);
  });
});
