import { Component, type ReactNode, Suspense, use } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cacheFulfilledByKey,
  cacheLoad,
  cacheLoadByKey,
  cacheLoadByObject,
} from '@/utils/cacheLoad';

class CapturingBoundary extends Component<{ readonly children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <p>failed</p> : this.props.children;
  }
}

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

describe('cacheLoad', () => {
  let previousActEnvironment: boolean | undefined;

  beforeEach(() => {
    previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  });

  afterEach(() => {
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });

  it('returns the same promise and loads once while the load is pending or fulfilled', async () => {
    const load = vi.fn(() => Promise.resolve('module'));
    const cached = cacheLoad(load);

    const first = cached();
    expect(cached()).toBe(first);
    await expect(first).resolves.toBe('module');
    expect(cached()).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps a rejected load: later calls return the same rejection without loading again', async () => {
    vi.useFakeTimers();
    try {
      const failure = new Error('init failed');
      const load = vi.fn<() => Promise<string>>().mockRejectedValue(failure);
      const cached = cacheLoad(load);

      const failed = cached();
      await expect(failed).rejects.toBe(failure);
      expect(cached()).toBe(failed);
      // Still the same rejection once every pending timer has run: the failure is never dropped later.
      await vi.runAllTimersAsync();
      expect(cached()).toBe(failed);
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('delivers a failure read with use() to the error boundary after one load', async () => {
    // A real root without act(): act() batches the Suspense retries a browser would run.
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    const load = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      throw new Error('init failed');
    });
    const cached = cacheLoad(load);
    function Reader() {
      return <p>{use(cached())}</p>;
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host, { onCaughtError: () => {} });

    try {
      root.render(
        <CapturingBoundary>
          <Suspense fallback={<p>loading</p>}>
            <Reader />
          </Suspense>
        </CapturingBoundary>,
      );
      await vi.waitFor(() => expect(host.textContent).toBe('failed'), { timeout: 1000 });

      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      root.unmount();
      host.remove();
    }
  });
});

describe('cacheLoadByKey', () => {
  it('loads each key once and keeps the keys apart', async () => {
    const load = vi.fn((id: string) => Promise.resolve(`spec ${id}`));
    const cached = cacheLoadByKey(load);

    const a = cached('a');
    const b = cached('b');
    expect(b).not.toBe(a);
    expect(cached('a')).toBe(a);
    await expect(a).resolves.toBe('spec a');
    await expect(b).resolves.toBe('spec b');
    expect(cached('b')).toBe(b);
    expect(load.mock.calls).toEqual([['a'], ['b']]);
  });

  it("keeps a key's rejection without affecting another key", async () => {
    const failure = new Error('a failed');
    const load = vi.fn((id: string) =>
      id === 'a' ? Promise.reject(failure) : Promise.resolve(`spec ${id}`),
    );
    const cached = cacheLoadByKey(load);

    const failed = cached('a');
    await expect(failed).rejects.toBe(failure);
    expect(cached('a')).toBe(failed);
    await expect(cached('b')).resolves.toBe('spec b');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('caches nothing when the load throws synchronously', () => {
    const load = vi.fn((id: string): Promise<string> => {
      throw new Error(`Missing spec for "${id}"`);
    });
    const cached = cacheLoadByKey(load);

    expect(() => cached('a')).toThrow('Missing spec for "a"');
    expect(() => cached('a')).toThrow('Missing spec for "a"');
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('cacheLoadByObject', () => {
  it('loads each key object once, rejection included, and keeps equal-looking objects apart', async () => {
    const failure = new Error('first failed');
    const first = { id: 'same' };
    const second = { id: 'same' };
    const load = vi.fn((key: { id: string }) =>
      key === first ? Promise.reject(failure) : Promise.resolve(key.id),
    );
    const cached = cacheLoadByObject(load);

    const failed = cached(first);
    await expect(failed).rejects.toBe(failure);
    expect(cached(first)).toBe(failed);
    const loaded = cached(second);
    expect(loaded).not.toBe(failed);
    await expect(loaded).resolves.toBe('same');
    expect(cached(second)).toBe(loaded);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('cacheFulfilledByKey', () => {
  it('shares a pending load and keeps it once fulfilled', async () => {
    const load = vi.fn((src: string) => Promise.resolve(`image ${src}`));
    const cached = cacheFulfilledByKey(load);

    const first = cached('/a.webp');
    expect(cached('/a.webp')).toBe(first);
    await expect(first).resolves.toBe('image /a.webp');
    expect(cached('/a.webp')).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('gives every waiting caller the same rejection, then drops it so the next call loads again', async () => {
    const failure = new Error('decode failed');
    const load = vi
      .fn<(src: string) => Promise<string>>()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce('image /a.webp');
    const cached = cacheFulfilledByKey(load);

    const first = cached('/a.webp');
    const waiting = cached('/a.webp');
    expect(waiting).toBe(first);
    await expect(first).rejects.toBe(failure);

    const retried = cached('/a.webp');
    expect(retried).not.toBe(first);
    await expect(retried).resolves.toBe('image /a.webp');
    expect(cached('/a.webp')).toBe(retried);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("drops only the failed key's entry", async () => {
    const load = vi.fn((src: string) =>
      src === '/broken.webp' ? Promise.reject(new Error('404')) : Promise.resolve(src),
    );
    const cached = cacheFulfilledByKey(load);

    const ok = cached('/ok.webp');
    await expect(cached('/broken.webp')).rejects.toThrow('404');
    await ok;
    expect(cached('/ok.webp')).toBe(ok);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
