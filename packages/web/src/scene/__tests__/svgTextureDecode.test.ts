/**
 * Bundled bitmap decoding retries a failed `decode()` with exponential backoff on a new image
 * element each time, logs every failure it retries, and settles one shared promise per URL.
 */
import { FETCH_RETRY_BASE_MS } from '@/config/networkRetry';
import { BITMAP_DECODE_ATTEMPTS, bitmapTexture } from '@/scene/svgTexture';

const recorded = vi.hoisted(() => ({
  images: [] as { src: string; crossOrigin: string | null }[],
  outcomes: [] as ('fail' | 'ok')[],
  warn: vi.fn(),
}));

vi.mock('pixi.js', () => ({
  ImageSource: class {
    constructor(readonly options: { resource: unknown }) {}
  },
  Texture: class {
    constructor(readonly options: { source: unknown }) {}
  },
}));

vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  return {
    ...actual,
    log: {
      ...actual.log,
      extend: (module: string) =>
        module === 'SceneTexture'
          ? { ...actual.log.extend(module), warn: recorded.warn }
          : actual.log.extend(module),
    },
  };
});

class FakeImage {
  crossOrigin: string | null = null;
  src = '';

  constructor() {
    recorded.images.push(this);
  }

  decode(): Promise<void> {
    const outcome = recorded.outcomes.shift();
    if (outcome === undefined) throw new Error('No decode outcome queued');
    return outcome === 'ok' ? Promise.resolve() : Promise.reject(new Error(`404 ${this.src}`));
  }
}

describe('bundled bitmap decoding', () => {
  beforeEach(() => {
    recorded.images = [];
    recorded.outcomes = [];
    recorded.warn.mockClear();
    vi.stubGlobal('Image', FakeImage);
    vi.useFakeTimers();
    return () => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    };
  });

  it('retries after one and then two base delays, on a new element, and resolves', async () => {
    recorded.outcomes = ['fail', 'fail', 'ok'];
    const texture = bitmapTexture('/assets/retry-ok.webp');

    await vi.advanceTimersByTimeAsync(0);
    expect(recorded.images).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FETCH_RETRY_BASE_MS - 1);
    expect(recorded.images).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(recorded.images).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(FETCH_RETRY_BASE_MS * 2 - 1);
    expect(recorded.images).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);

    await expect(texture).resolves.toBeDefined();
    expect(recorded.images).toHaveLength(3);
    expect(new Set(recorded.images).size).toBe(3);
    expect(recorded.images.every((image) => image.crossOrigin === 'anonymous')).toBe(true);
    expect(recorded.warn.mock.calls).toEqual([
      [
        'Scene bitmap failed to decode, retrying',
        {
          src: '/assets/retry-ok.webp',
          attempt: 1,
          attempts: BITMAP_DECODE_ATTEMPTS,
          delayMs: FETCH_RETRY_BASE_MS,
          errorName: 'Error',
          errorMessage: '404 /assets/retry-ok.webp',
          errorStack: expect.any(String) as unknown,
        },
        new Error('404 /assets/retry-ok.webp'),
      ],
      [
        'Scene bitmap failed to decode, retrying',
        {
          src: '/assets/retry-ok.webp',
          attempt: 2,
          attempts: BITMAP_DECODE_ATTEMPTS,
          delayMs: FETCH_RETRY_BASE_MS * 2,
          errorName: 'Error',
          errorMessage: '404 /assets/retry-ok.webp',
          errorStack: expect.any(String) as unknown,
        },
        new Error('404 /assets/retry-ok.webp'),
      ],
    ]);
  });

  it('shares one promise per URL while it decodes', async () => {
    recorded.outcomes = ['ok'];
    const first = bitmapTexture('/assets/shared.webp');
    const second = bitmapTexture('/assets/shared.webp');
    await Promise.all([first, second]);
    expect(recorded.images).toHaveLength(1);
  });

  it('rejects with the URL, the attempt count and the last failure once every attempt fails', async () => {
    recorded.outcomes = Array.from({ length: BITMAP_DECODE_ATTEMPTS }, () => 'fail' as const);
    const texture = bitmapTexture('/assets/broken.webp');
    const settled = expect(texture).rejects.toMatchObject({
      message: `Scene bitmap /assets/broken.webp failed to decode after ${BITMAP_DECODE_ATTEMPTS} attempts`,
      cause: new Error('404 /assets/broken.webp'),
    });
    await vi.runAllTimersAsync();
    await settled;
    expect(recorded.images).toHaveLength(BITMAP_DECODE_ATTEMPTS);
    expect(recorded.warn).toHaveBeenCalledTimes(BITMAP_DECODE_ATTEMPTS - 1);

    // The failed entry is dropped: a later caller (a frame's next mount) decodes anew.
    recorded.outcomes = ['ok'];
    await expect(bitmapTexture('/assets/broken.webp')).resolves.toBeDefined();
    expect(recorded.images).toHaveLength(BITMAP_DECODE_ATTEMPTS + 1);
  });
});
